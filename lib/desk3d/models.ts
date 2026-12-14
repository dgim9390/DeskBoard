import * as THREE from "three";
import { FLAT_KINDS, guessModel, guessProduct } from "@/lib/productLink";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { ChairKind, DeskItem, ItemColor, Lighting, Mount, ProductKind } from "@/store/useDeskStore";

/**
 * 제품 3D 모형. 단위는 cm, 제품 바닥 가운데가 원점, 앞(사용자 쪽)이 +z.
 * 위에서 본 크기(가로 width × 깊이 height)를 그대로 쓰고, 높이는 종류별 실제 비율로 정함.
 */

export interface ModelCtx {
  lighting: Lighting;
  mat: (color: string, o?: MatOpts) => THREE.Material;
  screen: THREE.Material;
  clock: THREE.Material;
  art: THREE.Material;
  calendar: THREE.Material;
  label: (text: string, dark: boolean) => THREE.Material;
  /** 사용자 제품 사진. 다 불러오면 onReady로 크기를 알려줌 */
  photo: (url: string, onReady: (tex: THREE.Texture) => void) => void;
  /** 사용자가 올린 3D 모델(.glb). 다 불러오면 원본 장면을 줌 (복제해서 씀) */
  glb: (url: string, onReady: (model: THREE.Object3D) => void) => void;
  /** 그림자를 만드는 조명 개수 제한용 */
  shadowLights: { count: number };
}

export interface MatOpts {
  rough?: number;
  metal?: number;
  emissive?: string;
  emissiveIntensity?: number;
  side?: THREE.Side;
}

interface Pal {
  body: string;
  trim: string;
  key: string;
  metal: number;
}
const PAL: Record<ItemColor, Pal> = {
  black: { body: "#2f3034", trim: "#3e3f44", key: "#38393e", metal: 0.15 }, // 너무 새까마면 3D에서 형태가 안 보이고 눈이 피로해 짙은 차콜로
  white: { body: "#e4e4e7", trim: "#cfd0d4", key: "#f6f6f7", metal: 0.15 },
};
/** 맥북·거치대 같은 알루미늄 */
const ALU: Record<ItemColor, string> = { black: "#47484d", white: "#d5d7db" };
/** 모니터 암 팔 색: 검정은 스페이스 그레이 금속(관절만 검정), 흰색은 실버 */
const ARM: Record<ItemColor, string> = { black: "#6a6d73", white: "#d5d7db" };

const WHITE_DEFAULT: ProductKind[] = [
  "macbook-open", "macbook-closed", "laptop-stand", "laptop-vertical-stand", "usbc-hub", "light-bar",
  "trackpad", "mug", "plant", "humidifier", "phone-stand", "tablet-stand",
];
const colorOf = (i: { kind?: ProductKind; color?: ItemColor }): ItemColor => i.color ?? (i.kind && WHITE_DEFAULT.includes(i.kind) ? "white" : "black");

/** 조명 세기 배율 (낮에는 제품 조명 끔) */
const glow = (l: Lighting) => (l === "night" ? 1 : l === "evening" ? 0.6 : 0);

// ── 도형 도우미 ──────────────────────────────────────────
function box(w: number, h: number, d: number, m: THREE.Material | THREE.Material[], x = 0, y = h / 2, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  return shadow(mesh);
}

function cyl(rTop: number, rBottom: number, h: number, m: THREE.Material, x = 0, y = h / 2, z = 0, seg = 32) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), m);
  mesh.position.set(x, y, z);
  return shadow(mesh);
}

/** a → b 를 잇는 막대 */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) {
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 16), m);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return shadow(mesh);
}

function shadow<T extends THREE.Object3D>(o: T): T {
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function pointLight(ctx: ModelCtx, color: string, power: number, pos: THREE.Vector3, distance = 120) {
  const k = glow(ctx.lighting);
  if (!k) return null;
  const l = new THREE.PointLight(color, power * k, distance, 1);
  l.position.copy(pos);
  return l;
}

/** 아래를 비추는 조명 (스탠드·라이트바). 그림자는 처음 2개만 */
function spotDown(ctx: ModelCtx, color: string, power: number, pos: THREE.Vector3, target: THREE.Vector3, angle = 0.9) {
  const k = glow(ctx.lighting);
  if (!k) return [];
  const s = new THREE.SpotLight(color, power * k, 220, angle, 0.6, 1);
  s.position.copy(pos);
  s.target.position.copy(target);
  if (ctx.shadowLights.count < 2) {
    ctx.shadowLights.count++;
    s.castShadow = true;
    s.shadow.mapSize.set(1024, 1024);
    s.shadow.bias = -0.0008;
    s.shadow.normalBias = 0.4;
  }
  return [s, s.target];
}

// ── 키보드 ──────────────────────────────────────────────
// 실제 배열을 1u(키 한 칸) 단위로 적고, 제품 크기에 맞춰 늘리거나 줄임.
// 각 줄: [키 너비(u), 앞 간격(u), 보조키 여부]. 숫자만 쓰면 일반 키
type Key = number | [number, number?, boolean?];
const K = (w: number, gap = 0, mod = true): Key => [w, gap, mod];
const ROW_F = (nav: boolean): Key[] => [K(1, 0), K(1, 1, false), 1, 1, 1, K(1, 0.5, false), 1, 1, 1, K(1, 0.5, false), 1, 1, 1, ...(nav ? [K(1, 0.25), K(1, 0), K(1, 0)] : [])];
const NAV3 = [K(1, 0.25), K(1, 0), K(1, 0)];
const MAIN: Key[][] = [
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, K(2)],
  [K(1.5), 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, K(1.5)],
  [K(1.75), 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, K(2.25)],
  [K(2.25), 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, K(2.75)],
  [K(1.25), K(1.25), K(1.25), [6.25, 0, false], K(1.25), K(1.25), K(1.25), K(1.25)],
];

interface Layout {
  rows: Key[][];
  /** F열 다음 줄 간격 */
  fGap: number;
  wU: number;
  dU: number;
}

function layoutFor(kind: ProductKind, w: number): Layout {
  if (kind === "numpad") {
    // 숫자 키패드: 4열 5줄, 맨 아래 0은 두 칸
    const rows: Key[][] = [[K(1), K(1), K(1), K(1)], [1, 1, 1, K(1)], [1, 1, 1, K(1)], [1, 1, 1, K(1)], [[2, 0, false], 1, K(1)]];
    return { rows, fGap: 0, wU: 4, dU: 5 };
  }
  if (kind === "keyboard-full" || w >= 41) {
    // 풀사이즈: 본체(15u) + 방향키 묶음(3u) + 숫자패드(4u)
    const rows: Key[][] = [
      ROW_F(true),
      [...MAIN[0], ...NAV3, K(1, 0.25), K(1, 0), K(1, 0), K(1, 0)],
      [...MAIN[1], ...NAV3, K(1, 0.25, false), 1, 1, K(1)],
      [...MAIN[2], K(1, 3.5, false), 1, 1],
      [...MAIN[3], K(1, 1.25), K(1, 1.25, false), 1, 1, K(1)],
      [...MAIN[4], K(1, 0.25), K(1, 0), K(1, 0), K(2, 0.25, false), 1],
    ];
    return { rows, fGap: 0.5, wU: 22.5, dU: 6.5 };
  }
  if (w >= 33) {
    const rows = [ROW_F(true), [...MAIN[0], ...NAV3], [...MAIN[1], ...NAV3], [...MAIN[2]], [...MAIN[3], K(1, 1.25)], [...MAIN[4], K(1, 0.25), K(1, 0), K(1, 0)]];
    return { rows, fGap: 0.5, wU: 18.25, dU: 6.5 };
  }
  // 75% 배열 (작은 키보드): 간격 없이 촘촘하게
  const rows: Key[][] = [
    [K(1), ...Array(12).fill(1), K(1), K(1), K(1)],
    [...MAIN[0], K(1)],
    [...MAIN[1], K(1)],
    [...MAIN[2], K(1)],
    [K(2.25), 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, K(1.75), K(1), K(1)],
    [K(1.25), K(1.25), K(1.25), [6.25, 0, false], K(1), K(1), K(1), K(1), K(1), K(1)],
  ];
  return { rows, fGap: 0.25, wU: 16, dU: 6.25 };
}

/** 위가 좁은 키캡 모양 (사각뿔대). 바닥 1×1, 높이 1 기준 → 키마다 크기 조절 */
let capGeo: THREE.BufferGeometry | null = null;
function keycapGeometry() {
  if (!capGeo) {
    capGeo = new THREE.CylinderGeometry(0.78 * Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1);
    capGeo.rotateY(Math.PI / 4);
    capGeo.userData.shared = true; // 모든 키보드가 같이 씀 (지우지 않음)
  }
  return capGeo;
}

function keyboardModel(ctx: ModelCtx, w: number, d: number, p: Pal, kind: ProductKind): THREE.Object3D[] {
  const L = layoutFor(kind, w);
  const u = Math.min((w - 1.4) / L.wU, (d - 1.2) / L.dU);
  const kw = L.wU * u;
  const kd = L.dU * u;
  const g = new THREE.Group();
  const caseH = 1.8;
  g.add(box(w, caseH, d, ctx.mat(p.body, { rough: 0.45, metal: p.metal })));
  g.add(box(kw + 0.3, 0.1, kd + 0.3, ctx.mat("#151618", { rough: 0.9 }), 0, caseH + 0.05, 0)); // 키 사이로 보이는 바닥판

  const keys: { x: number; z: number; w: number; mod: boolean }[] = [];
  let z = -kd / 2;
  L.rows.forEach((row, r) => {
    let x = -kw / 2;
    for (const k of row) {
      const [kwU, gap = 0, mod = false] = typeof k === "number" ? [k, 0, false] : k;
      x += gap * u;
      keys.push({ x: x + (kwU * u) / 2, z: z + u / 2, w: kwU * u, mod });
      x += kwU * u;
    }
    z += u + (r === 0 ? L.fGap * u : 0);
  });
  const capH = Math.max(0.6, u * 0.5);
  const geo = keycapGeometry();
  const alpha = new THREE.InstancedMesh(geo, ctx.mat(p.key, { rough: 0.65 }), keys.length);
  const mods = new THREE.InstancedMesh(geo, ctx.mat(p.trim, { rough: 0.65 }), keys.length);
  const m = new THREE.Matrix4();
  let na = 0;
  let nm = 0;
  for (const k of keys) {
    m.compose(v(k.x, caseH + 0.1 + capH / 2, k.z), new THREE.Quaternion(), v(k.w - u * 0.1, capH, u * 0.9));
    if (k.mod) mods.setMatrixAt(nm++, m);
    else alpha.setMatrixAt(na++, m);
  }
  alpha.count = na;
  mods.count = nm;
  for (const inst of [alpha, mods]) {
    inst.castShadow = inst.receiveShadow = true;
    g.add(inst);
  }
  // 뒤쪽이 살짝 높은 경사
  g.rotation.x = Math.atan(1 / d);
  g.position.y = 0.4;
  return [g];
}

/** 스트림덱 같은 LCD 버튼 컨트롤러: 받침대 위 비스듬한 본체, 5×3 빛나는 버튼 */
const DECK_COLORS = ["#ff5a5f", "#ffb020", "#3dd68c", "#3b82f6", "#a855f7", "#14b8a6", "#f472b6", "#facc15", "#60a5fa", "#fb923c", "#22c55e", "#e879f9", "#38bdf8", "#f87171", "#a3e635"];
function streamDeck(ctx: ModelCtx, w: number, d: number, p: Pal): THREE.Object3D[] {
  const body = new THREE.Group();
  const bd = d * 0.82;
  const bh = 2;
  body.add(box(w, bh, bd, ctx.mat(p.body, { rough: 0.5 }), 0, bh / 2, 0));
  const cols = 5;
  const rows = 3;
  const pitch = Math.min((w - 1.6) / cols, (bd - 1.4) / rows);
  const lit = 0.55 + glow(ctx.lighting) * 0.6;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const color = DECK_COLORS[r * cols + c];
      const key = box(pitch * 0.78, 0.3, pitch * 0.78, ctx.mat("#17181b", { rough: 0.3, emissive: color, emissiveIntensity: lit }), (c - (cols - 1) / 2) * pitch, bh + 0.15, (r - (rows - 1) / 2) * pitch);
      key.castShadow = false;
      body.add(key);
    }
  }
  // 받침대: 뒤를 들어 약 30° 기울임
  const tilt = 0.52;
  body.rotation.x = tilt;
  body.position.set(0, Math.sin(tilt) * (bd / 2) + 0.6, -d * 0.04);
  const foot = ctx.mat(p.trim, { rough: 0.5, metal: 0.3 });
  return [body, box(w * 0.7, 0.6, d * 0.7, foot, 0, 0.3, -d * 0.1), box(w * 0.5, Math.sin(tilt) * bd, 0.8, foot, 0, (Math.sin(tilt) * bd) / 2, -d * 0.4)];
}

// ── 마우스 ──────────────────────────────────────────────
/**
 * 마우스 모형: 반구를 늘려 손바닥이 닿는 뒤쪽이 가장 높고 앞(버튼 쪽)으로 낮아지는 곡선.
 * 가로(w)·깊이(d)·높이(tall)는 실제 크기(cm) 그대로
 */
function mouseShape(w: number, d: number, tall: number, body: THREE.Material, accent: THREE.Material): THREE.Object3D[] {
  const geo = new THREE.SphereGeometry(1, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2);
  const pos = geo.attributes.position;
  const hump = (zn: number) => 1 - 0.42 * ((zn + 0.25) / 1.25) ** 2; // 뒤쪽(-z)에 봉우리
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const taper = 1 - 0.08 * z; // 앞쪽이 살짝 좁음
    // y**0.7: 옆면은 세우고 윗면은 완만하게 (반구보다 실제 마우스처럼 납작한 등)
    pos.setXYZ(i, x * (w / 2) * taper, y ** 0.7 * tall * hump(z), z * (d / 2));
  }
  geo.computeVertexNormals();
  const shell = shadow(new THREE.Mesh(geo, body));
  // 휠: 앞쪽 가운데, 표면에 반쯤 묻힘
  const zn = 0.3;
  const topY = tall * hump(zn) * Math.sqrt(1 - zn * zn);
  const r = Math.min(0.85, w * 0.1);
  const wheel = cyl(r, r, Math.min(0.7, w * 0.085), accent, 0, topY - r * 0.45, zn * (d / 2), 24);
  // 바닥 테두리: 바닥면 밑판이 살짝 보이게
  const skirt = cyl(1, 1, 0.35, accent, 0, 0.175, 0, 48);
  skirt.scale.set((w / 2) * 0.96, 1, (d / 2) * 0.96);
  wheel.rotation.z = Math.PI / 2;
  // 좌우 버튼 경계: 휠 앞뒤로 가는 홈
  const groove = box(0.06, 0.08, d * 0.2, accent, 0, tall * hump(0.66) * Math.sqrt(1 - 0.66 * 0.66) - 0.03, 0.66 * (d / 2));
  groove.rotation.x = 0.45;
  // 위에서는 +z(앞)에 휠을 만들었으므로, 휠·버튼이 모니터 쪽(-z)·손바닥이 사용자 쪽을 향하도록 돌림
  const g = new THREE.Group();
  g.add(shell, wheel, groove, skirt);
  g.rotation.y = Math.PI;
  return [g];
}

/**
 * 사진 속 제품의 평균 색. 3D 모형을 제품 색으로 칠할 때 씀.
 * 투명한 배경은 빼고, 배경을 지우지 않은 사진이면 가장자리 색(배경)과 비슷한 픽셀도 뺌
 */
function averageColor(tex: THREE.Texture): string | null {
  const N = 32;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  let px: Uint8ClampedArray;
  try {
    g.drawImage(tex.image as CanvasImageSource, 0, 0, N, N);
    px = g.getImageData(0, 0, N, N).data;
  } catch {
    return null;
  }
  // 가장자리가 대부분 불투명하면 배경이 남아 있는 사진 → 가장자리 평균을 배경색으로
  let br = 0;
  let bgc = 0;
  let bb = 0;
  let bn = 0;
  let opaque = 0;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (x > 0 && y > 0 && x < N - 1 && y < N - 1) continue;
      const i = (y * N + x) * 4;
      if (px[i + 3] < 128) continue;
      opaque++;
      br += px[i];
      bgc += px[i + 1];
      bb += px[i + 2];
      bn++;
    }
  const hasBg = opaque > (4 * N - 4) * 0.6;
  const bg = bn ? [br / bn, bgc / bn, bb / bn] : [0, 0, 0];
  let r = 0;
  let gg = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    if (hasBg && Math.hypot(px[i] - bg[0], px[i + 1] - bg[1], px[i + 2] - bg[2]) < 45) continue;
    r += px[i];
    gg += px[i + 1];
    b += px[i + 2];
    n++;
  }
  return n ? `rgb(${Math.round(r / n)}, ${Math.round(gg / n)}, ${Math.round(b / n)})` : null;
}

// ── 종류별 모형 ──────────────────────────────────────────
type Build = (ctx: ModelCtx, w: number, d: number, p: Pal, item: DeskItem) => THREE.Object3D[];

const SCREEN_GLOW = "#8fb6ff";
/** 스피커 받침대 기본 높이(cm) */
const STAND_TOP = 12;
/** 데스크 선반 윗판 높이(cm) */
const SHELF_TOP = 28;
const HEADPHONES_URL = "/_expo/models/headphones.glb";

type MonitorPose = Pick<DeskItem, "pivot" | "tilt" | "swivel" | "raise">;
const D2R = Math.PI / 180;
/** 세로(피벗)는 일반 모니터만 (울트라와이드는 세로로 쓰지 않음) */
const isPortrait = (pose: MonitorPose, ultra: boolean) => !!pose.pivot && !ultra;
/** 화면 가운데 높이: 세로로 돌리면 아래 끝이 원래 높이에 오도록 올림 */
const monitorCenterY = (w: number, ph: number, standH: number, pose: MonitorPose, ultra: boolean) => standH + (pose.raise ?? 0) + (isPortrait(pose, ultra) ? w : ph) / 2;

/** 모니터 화면(패널) 앞뒤 위치. 받침대면 받침 한가운데 목 바로 앞, 암에 달면 2D 그림처럼 클램프보다 앞으로 나옴 */
const monitorPanelZ = (d: number, arm: boolean) => (arm ? -d / 2 + d * 0.62 : 2.8);

/**
 * 모니터 암 (실제 가스 스프링 암 모양): 책상 클램프 → 짧은 기둥 → 어깨 관절 → 아래팔 → 팔꿈치 관절
 * → 위팔(아래에 가스 스프링) → 틸트 관절 → VESA 판. clamp는 책상 위 클램프 자리(y=0)
 */
function armParts(ctx: ModelCtx, color: string, clamp: THREE.Vector3, elbow: THREE.Vector3, head: THREE.Vector3, plateZ: number): THREE.Object3D[] {
  // 반사할 주변 풍경이 없어 금속감을 높이면 검게 보이므로 살짝만
  const metal = ctx.mat(color, { rough: 0.4, metal: 0.25 });
  const dark = ctx.mat("#1f2023", { rough: 0.5, metal: 0.2 });
  const { x, z } = clamp;
  const poleTop = 12;
  const shoulder = v(x, poleTop + 1.6, z);
  const along = (t: number, dy: number) => elbow.clone().lerp(head, t).add(v(0, dy, 0));
  const tiltBall = shadow(new THREE.Mesh(new THREE.SphereGeometry(1.7, 16, 12), dark));
  tiltBall.position.copy(head);
  return [
    box(7, 1.2, 9, metal, x, 0.6, z), // 클램프 받침판
    box(5.4, 3.2, 6.2, dark, x, 2.8, z - 0.6), // 클램프 몸통
    cyl(1.8, 1.8, poleTop - 4.4, metal, x, 4.4 + (poleTop - 4.4) / 2, z), // 기둥
    cyl(2.5, 2.5, 3.2, dark, x, shoulder.y, z), // 어깨 관절
    rod(shoulder, elbow, 1.6, metal), // 아래팔
    cyl(2.3, 2.3, 3.6, dark, elbow.x, elbow.y, elbow.z), // 팔꿈치 관절
    rod(elbow, head, 1.9, metal), // 위팔
    rod(along(0.12, -1.9), along(0.78, -1.9), 0.85, dark), // 가스 스프링
    tiltBall, // 틸트 관절
    rod(head, v(head.x, head.y, plateZ + Math.sign(head.z - plateZ) * 0.3), 1.1, dark),
    box(10, 10, 0.6, metal, head.x, head.y, plateZ), // VESA 판
  ];
}

/** 모니터 (울트라와이드는 살짝 휘게) */
function monitor(ctx: ModelCtx, w: number, d: number, p: Pal, ultra: boolean, arm?: Mount, pose: MonitorPose = {}): THREE.Object3D[] {
  const ph = w * (ultra ? 0.43 : 0.575);
  const standH = arm ? 14 : 11;
  const panelZ = monitorPanelZ(d, !!arm);
  const cy = monitorCenterY(w, ph, standH, pose, ultra);
  const curve = ultra ? w * 0.07 : 0;
  const bend = (g: THREE.BufferGeometry) => {
    if (!curve) return g;
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getX(i) / (w / 2);
      pos.setZ(i, pos.getZ(i) + t * t * curve);
    }
    g.computeVertexNormals();
    return g;
  };
  const out: THREE.Object3D[] = [];
  // 화면(패널·유리·뒷판)은 한 덩어리로 가운데를 기준으로 돌림: 스위블(좌우) → 틸트(뒤로 젖힘) → 피벗(세로)
  const head = new THREE.Group();
  head.position.set(0, cy, panelZ);
  head.rotation.order = "YXZ";
  head.rotation.set(-(pose.tilt ?? 0) * D2R, (pose.swivel ?? 0) * D2R, isPortrait(pose, ultra) ? Math.PI / 2 : 0);
  head.add(shadow(new THREE.Mesh(bend(new THREE.BoxGeometry(w, ph, 1.4, 32, 1, 1)), ctx.mat(p.body, { rough: 0.45, metal: 0.2 }))));
  const screen = new THREE.Mesh(bend(new THREE.PlaneGeometry(w - 1.4, ph - 1.6, 32, 1)), ctx.screen);
  screen.position.set(0, 0.2, 0.72);
  head.add(screen, box(w * 0.46, ph * 0.5, 2.2, ctx.mat(p.trim, { rough: 0.55 }), 0, -ph * 0.02, -1.6));
  out.push(head);

  const metal = ctx.mat(arm ? ALU[arm.color] : p.trim, { rough: 0.35, metal: 0.6 });
  if (arm) {
    // 2D 그림과 같은 자리: 뒤쪽 왼편 클램프 → 팔꿈치 → 화면 뒤 가운데 VESA (화면은 클램프보다 앞으로 나옴)
    out.push(...armParts(ctx, ARM[arm.color], v(-w * 0.3, 0, -d / 2 + 3.5), v(-w * 0.16, standH + ph * 0.28, -d / 2 + d * 0.3), v(0, cy, panelZ - 6), panelZ - 3));
  } else {
    // 받침대: 얇고 둥근 받침 한가운데에서 목이 올라가 화면 뒤를 받침
    const bw = Math.min(26, w * 0.42);
    const bd = Math.max(6, d - 3);
    const base = softBox(bw, 1, bd, Math.min(3, bd * 0.3), metal);
    base.position.y = 0.5;
    out.push(base);
    const neck = softBox(5.5, cy, 2.4, 0.8, metal);
    neck.position.y = cy / 2;
    out.push(neck);
  }
  const l = pointLight(ctx, SCREEN_GLOW, 70, v(0, cy, panelZ + 20), 220);
  if (l) out.push(l);
  return out;
}

/** 수직 거치대에 세운 노트북 (덮은 채로): 위에서 본 가로(w)는 두께, 깊이(d)는 노트북 가로 */
function verticalLaptop(ctx: ModelCtx, w: number, d: number, m: Mount, shell: THREE.Material): THREE.Object3D[] {
  const H = Math.min(m.hostWidth, m.hostHeight);
  const sd = Math.min(d * 0.6, 18);
  const sm = ctx.mat(ALU[m.color], { rough: 0.35, metal: 0.6 });
  return [box(Math.max(w, 5), 2, sd, sm), box(1, 6, sd, sm, -1.5, 3), box(1, 6, sd, sm, 1.5, 3), box(1.5, H, d * 0.97, shell, 0, 1.5 + H / 2)];
}

/** 노트북 (펼침). 받침대에 올리면 뒤쪽을 들어 올림 */
function laptopOpen(ctx: ModelCtx, w: number, d: number, color: string, stand?: Mount): THREE.Object3D[] {
  const g = new THREE.Group();
  const shell = ctx.mat(color, { rough: 0.35, metal: 0.55 });
  const deck = ctx.mat("#1e1f21", { rough: 0.8 });
  g.add(box(w, 1.3, d, shell, 0, 0.65, 0));
  g.add(box(w * 0.86, 0.1, d * 0.42, deck, 0, 1.33, -d * 0.18)); // 키보드 자리
  g.add(box(w * 0.36, 0.06, d * 0.3, ctx.mat(color, { rough: 0.2, metal: 0.4 }), 0, 1.33, d * 0.27)); // 트랙패드
  const lid = new THREE.Group();
  lid.position.set(0, 1.3, -d / 2);
  const lh = d * 0.94;
  lid.add(box(w, lh, 0.5, shell, 0, lh / 2, 0));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.92, lh * 0.88), ctx.screen);
  screen.position.set(0, lh * 0.52, 0.26);
  lid.add(screen);
  const baseTilt = stand ? Math.atan(9 / d) : 0;
  lid.rotation.x = -0.26 + baseTilt; // 사용자 쪽에서 보기에 약 15° 뒤로 젖힘
  g.add(lid);
  const out: THREE.Object3D[] = [];
  if (stand) {
    const m = ctx.mat(ALU[stand.color], { rough: 0.35, metal: 0.6 });
    for (const sx of [-1, 1]) {
      const rail = shadow(new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, d * 1.02), m));
      rail.position.set(sx * w * 0.36, 4 + 4.5, 0);
      rail.rotation.x = baseTilt;
      out.push(rail);
      out.push(box(1.4, 13, 1.4, m, sx * w * 0.36, 6.5, -d / 2 + 1));
      out.push(box(1.4, 4, 1.4, m, sx * w * 0.36, 2, d / 2 - 1));
    }
    g.position.y = 9.2;
    g.rotation.x = baseTilt;
  }
  g.traverse((o) => shadow(o));
  const l = pointLight(ctx, SCREEN_GLOW, 30, v(0, 18 + (stand ? 9 : 0), 8), 120);
  if (l) out.push(l);
  return [g, ...out];
}

const BUILD: Partial<Record<ProductKind, Build>> = {
  keyboard: (ctx, w, d, p) => keyboardModel(ctx, w, d, p, "keyboard"),
  "keyboard-full": (ctx, w, d, p) => keyboardModel(ctx, w, d, p, "keyboard-full"),
  "macro-pad": (ctx, w, d, p) => streamDeck(ctx, w, d, p),
  numpad: (ctx, w, d, p) => keyboardModel(ctx, w, d, p, "numpad"),

  // ── 책상 세팅 확장 ──
  "pc-tower": (ctx, w, d, p, item) => {
    const H = item.tall ?? 46;
    const k = glow(ctx.lighting);
    const out: THREE.Object3D[] = [box(w, H, d, ctx.mat(p.body, { rough: 0.45, metal: 0.3 }), 0, H / 2 + 1.2)];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(box(3, 1.2, 3, ctx.mat("#1b1c1f"), sx * (w / 2 - 3), 0.6, sz * (d / 2 - 4))); // 받침 발
    // 왼쪽 유리 옆판 + 안쪽 RGB 빛
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(d * 0.9, H * 0.86), ctx.mat("#1a1033", { rough: 0.1, metal: 0.3, emissive: "#7c3aed", emissiveIntensity: 0.25 + k * 0.9 }));
    glass.rotation.y = -Math.PI / 2;
    glass.position.set(-w / 2 - 0.02, H / 2 + 1.2, 0);
    out.push(glass);
    // 앞면 팬 자리 3개
    for (let i = 0; i < 3; i++) {
      const fan = cyl(w * 0.32, w * 0.32, 0.3, ctx.mat(p.trim, { rough: 0.6 }), 0, 1.2 + H * (0.22 + i * 0.28), d / 2 + 0.05, 32);
      fan.rotation.x = Math.PI / 2;
      out.push(fan);
    }
    const l = pointLight(ctx, "#a855f7", 30, v(-w / 2 - 8, H * 0.5, 0), 80);
    if (l) out.push(l);
    return out;
  },
  "mini-pc": (ctx, w, d, _p, item) => {
    const H = item.tall ?? 5;
    const m = ctx.mat(ALU[colorOf(item)], { rough: 0.35, metal: 0.6 });
    return [box(w, H - 0.4, d, m, 0, 0.4 + (H - 0.4) / 2), cyl(Math.min(w, d) * 0.42, Math.min(w, d) * 0.42, 0.4, ctx.mat("#1b1c1f"), 0, 0.2)];
  },
  webcam: (ctx, w, d, p) => {
    // 모니터 위(또는 책상)에 걸치는 몸통 + 렌즈. 뒤로 클립
    const body = box(w, 3, Math.max(2.5, d * 0.75), ctx.mat(p.body, { rough: 0.4 }), 0, 1.6, 0.6);
    const lens = cyl(1, 1, 0.4, ctx.mat("#050507", { rough: 0.15, metal: 0.5 }), 0, 1.6, 0.6 + Math.max(2.5, d * 0.75) / 2 + 0.1, 24);
    lens.rotation.x = Math.PI / 2;
    const clip = box(w * 0.3, 0.6, 4, ctx.mat(p.trim), 0, 0.1, -1.6);
    return [body, lens, clip];
  },
  gamepad: (ctx, w, d, p, item) => {
    // 2D 그림과 같은 윤곽(155×105)을 둥글게 돌출한 몸통 + 손잡이 아래 볼록함 + 스틱·십자키·버튼
    const at = (ax: number, ay: number) => [((ax - 77.5) / 155) * w, ((ay - 52.5) / 105) * d] as const; // 그림 좌표 → (x, z)
    const s = new THREE.Shape();
    const mv = (ax: number, ay: number) => { const [x, z] = at(ax, ay); s.moveTo(x, -z); };
    const q = (cx: number, cy: number, ax: number, ay: number) => { const [x1, z1] = at(cx, cy); const [x2, z2] = at(ax, ay); s.quadraticCurveTo(x1, -z1, x2, -z2); };
    const ln = (ax: number, ay: number) => { const [x, z] = at(ax, ay); s.lineTo(x, -z); };
    mv(30, 18); q(77, 6, 125, 18); q(150, 26, 152, 66); q(154, 98, 132, 100); q(116, 101, 106, 80); ln(49, 80); q(39, 101, 23, 100); q(1, 98, 3, 66); q(5, 26, 30, 18);
    const T = 2.2;
    const geo = new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: true, bevelThickness: 0.9, bevelSize: 0.9, bevelSegments: 5, curveSegments: 24 });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0.9, 0);
    const m = ctx.mat(p.body, { rough: 0.45 });
    const body = shadow(new THREE.Mesh(geo, m));
    const top = T + 1.8;
    const dark = ctx.mat("#1c1d20", { rough: 0.7 });
    const grip = (ax: number) => {
      const [x, z] = at(ax, 86);
      const g = shadow(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), m));
      g.scale.set(w * 0.13, 1.6, d * 0.2);
      g.position.set(x, 1.6, z);
      return g;
    };
    const stick = (ax: number, ay: number) => {
      const [x, z] = at(ax, ay);
      return [cyl(1.15, 1.15, 0.3, dark, x, top + 0.1, z, 24), cyl(0.35, 0.35, 0.9, dark, x, top + 0.6, z, 12), cyl(1, 0.95, 0.45, dark, x, top + 1.15, z, 24)];
    };
    const [dx, dz] = at(53, 69);
    const face = ctx.mat(p === PAL.black ? "#4a4b51" : "#c9cace", { rough: 0.4 });
    const btns = [[118, 32], [107, 44], [129, 44], [118, 56]].map(([ax, ay]) => { const [x, z] = at(ax, ay); return cyl(0.6, 0.6, 0.5, face, x, top + 0.2, z, 16); });
    const simple = [
      body, grip(26), grip(129),
      ...stick(45, 44), ...stick(98, 66),
      box(0.9, 0.5, 2.6, face, dx, top + 0.2, dz), box(2.6, 0.5, 0.9, face, dx, top + 0.2, dz),
      ...btns,
      box(w * 0.16, 0.6, d * 0.1, dark, 0, top, -d * 0.36 + 0.4), // 가운데 홈(터치패드·버튼 자리)
    ];
    // 플레이스테이션 패드는 생김새가 달라 단순한 모형으로
    if (/듀얼|dual|ps\s?[345]|플레이|playstation/i.test(item.name)) return simple;
    return [realModel(ctx, "/_expo/models/gamepad.glb", Math.min(w, d / 0.691), p, simple)]; // 모델 크기 1×0.691
  },
  handheld: (ctx, w, d, p) => {
    // 눕혀 둔 휴대용 게임기: 얇은 가운데 판 + 두툼하고 둥근 양쪽 손잡이, 유리 화면, 스틱·십자키·버튼·어깨 버튼
    const T = 1.5;
    const m = ctx.mat(p.body, { rough: 0.5 });
    const dark = ctx.mat("#1c1d20", { rough: 0.7 });
    const face = ctx.mat(p === PAL.black ? "#4a4b51" : "#c9cace", { rough: 0.4 });
    const gw = w * 0.24;
    const mid = softBox(w - gw, T, d * 0.94, 0.6, m);
    mid.position.y = T / 2;
    const out: THREE.Object3D[] = [mid];
    for (const sx of [-1, 1]) {
      const grip = softBox(gw, T + 0.9, d, Math.min(d * 0.45, gw * 0.48), m);
      grip.position.set(sx * (w / 2 - gw / 2), (T + 0.9) / 2, 0);
      out.push(grip, box(gw * 0.7, 0.9, 0.8, face, sx * (w / 2 - gw / 2), T + 0.45, -d / 2 + 0.3)); // 어깨 버튼
    }
    const sw = w - gw * 2 - 1.2;
    out.push(box(sw + 0.8, 0.12, d * 0.86, ctx.mat("#0d0e10", { rough: 0.15, metal: 0.2 }), 0, T + 0.06, 0)); // 화면 유리(베젤)
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(sw, d * 0.76), ctx.screen);
    screen.rotation.x = -Math.PI / 2;
    screen.position.y = T + 0.13;
    out.push(screen);
    const gt = T + 0.9;
    const cx = w / 2 - gw / 2;
    const stick = (x: number, z: number) => [cyl(1, 1, 0.25, dark, x, gt + 0.1, z, 24), cyl(0.85, 0.8, 0.5, dark, x, gt + 0.5, z, 24)];
    out.push(...stick(-cx, -d * 0.2), ...stick(cx, d * 0.18));
    out.push(box(0.6, 0.35, 1.9, face, -cx, gt + 0.15, d * 0.2), box(1.9, 0.35, 0.6, face, -cx, gt + 0.15, d * 0.2)); // 십자키
    for (const [ox, oz] of [[0, -0.75], [-0.75, 0], [0.75, 0], [0, 0.75]]) out.push(cyl(0.4, 0.4, 0.4, face, cx + ox, gt + 0.15, -d * 0.2 + oz, 14));
    return out;
  },
  console: (ctx, w, d, p, item) => {
    const H = item.tall ?? 30;
    const shell = ctx.mat(p.body, { rough: 0.45 });
    const core = ctx.mat("#17181b", { rough: 0.55 });
    if (Math.abs(w - d) < 2) {
      // 정사각 기둥형(Xbox 시리즈 X): 검은 몸통 + 윗면 둥근 통풍구
      const body = softBox(w, H, d, 1, core);
      body.position.y = H / 2;
      const vent = cyl(w * 0.4, w * 0.4, 0.3, ctx.mat("#0b0b0d", { rough: 0.9 }), 0, H + 0.05, 0, 48);
      const accent = cyl(w * 0.36, w * 0.36, 0.32, ctx.mat("#1f6f3a", { rough: 0.6, emissive: "#22c55e", emissiveIntensity: 0.15 }), 0, H + 0.02, 0, 48);
      return [body, accent, vent];
    }
    // 세워 둔 슬림형(PS5): 검은 가운데 몸통을 흰 양쪽 덮개가 감싸고, 덮개는 위로 살짝 더 솟음
    const body = softBox(w * 0.55, H * 0.96, d * 0.92, 0.8, core);
    body.position.y = H * 0.48 + 0.6;
    const out: THREE.Object3D[] = [body, box(w * 0.7, 0.6, d * 0.5, core, 0, 0.3, 0)];
    for (const sx of [-1, 1]) {
      const panel = softBox(w * 0.2, H, d, Math.min(2.5, w * 0.09), shell);
      panel.position.set(sx * (w / 2 - w * 0.1), H / 2 + 0.6, 0);
      out.push(panel);
    }
    return out;
  },
  "drawing-tablet": (ctx, w, d) => {
    const area = box(w * 0.74, 0.05, d * 0.8, ctx.mat("#2a2a30", { rough: 0.85 }), w * 0.08, 0.9, 0);
    area.castShadow = false;
    return [box(w, 0.9, d, ctx.mat("#25262a", { rough: 0.6 })), area, rod(v(-w * 0.1, 1.4, d * 0.32), v(w * 0.35, 1.4, -d * 0.25), 0.5, ctx.mat("#52525b", { rough: 0.4, metal: 0.4 }))];
  },
  "audio-interface": (ctx, w, d, p, item) => {
    const H = item.tall ?? 5;
    const knobM = ctx.mat(p.trim, { rough: 0.35, metal: 0.6 });
    const out: THREE.Object3D[] = [box(w, H, d, ctx.mat(p.body, { rough: 0.5, metal: 0.2 }))];
    out.push(cyl(d * 0.24, d * 0.26, 2, knobM, w * 0.21, H + 1, 0, 32)); // 큰 볼륨
    for (const x of [-0.28, -0.1]) out.push(cyl(d * 0.11, d * 0.12, 1.2, knobM, w * x, H + 0.6, -d * 0.1, 24));
    const k = glow(ctx.lighting);
    for (const x of [-0.28, -0.1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(d * 0.13, 0.12, 8, 24), ctx.mat("#22c55e", { emissive: "#22c55e", emissiveIntensity: 0.4 + k }));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(w * x, H + 0.05, -d * 0.1);
      out.push(ring);
    }
    return out;
  },
  "key-light": (ctx, w, d, p, item) => {
    const H = item.tall ?? 45;
    const m = ctx.mat(p.body, { rough: 0.4, metal: 0.4 });
    const k = glow(ctx.lighting);
    const pw = w * 0.9;
    const panel = new THREE.Group();
    panel.add(box(pw, pw * 0.62, 2.4, m, 0, 0, 0));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(pw * 0.92, pw * 0.56), ctx.mat("#fffaf0", { emissive: "#fff3dc", emissiveIntensity: 0.35 + k * 1.6 }));
    face.position.z = 1.25;
    panel.add(face);
    panel.position.set(0, H, -d * 0.1);
    panel.rotation.x = 0.35; // 책상 쪽으로 살짝 숙임
    const out: THREE.Object3D[] = [cyl(Math.min(w, d) * 0.42, Math.min(w, d) * 0.45, 1.4, m), rod(v(0, 1.4, 0), v(0, H - pw * 0.25, -d * 0.1), 0.8, m), panel];
    out.push(...spotDown(ctx, "#fff3dc", 240, v(0, H, -d * 0.1 + 2), v(0, 0, d * 1.5), 0.9));
    return out;
  },
  "mood-light": (ctx, w, d, _p, item) => {
    const H = item.tall ?? 15;
    const r = Math.min(w, d) / 2;
    const k = glow(ctx.lighting);
    const shade = shadow(new THREE.Mesh(new THREE.SphereGeometry(r * 0.95, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), ctx.mat("#fff4dc", { rough: 0.6, emissive: "#ffcf87", emissiveIntensity: 0.3 + k * 1.4 })));
    shade.scale.y = (H - 2) / (r * 0.95);
    shade.position.y = 2;
    const out: THREE.Object3D[] = [cyl(r, r, 2, ctx.mat("#c9a27a", { rough: 0.7 })), shade];
    const l = pointLight(ctx, "#ffcf87", 45, v(0, H * 0.6, 0), 120);
    if (l) out.push(l);
    return out;
  },
  candle: (ctx, w, d, _p, item) => {
    const H = item.tall ?? 9;
    const r = Math.min(w, d) / 2;
    const k = glow(ctx.lighting);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.6, 16), ctx.mat("#ffd27a", { emissive: "#ffb347", emissiveIntensity: 0.6 + k * 2 }));
    flame.position.y = H + 0.9;
    const out: THREE.Object3D[] = [cyl(r, r * 0.95, H, ctx.mat("#e9e3da", { rough: 0.35 })), cyl(r * 0.85, r * 0.85, 0.2, ctx.mat("#f6efe4", { rough: 0.9 }), 0, H - 0.6), flame];
    const l = pointLight(ctx, "#ffb347", 18, v(0, H + 2, 0), 70);
    if (l) out.push(l);
    return out;
  },
  "desk-shelf": (ctx, w, d, p, item) => {
    // 2단 선반: 양옆 판 + 가운데 판 + 윗판 (윗판 위에 제품을 올릴 수 있음)
    const H = item.tall ?? SHELF_TOP;
    const m = ctx.mat(p.body, { rough: 0.55 });
    return [box(1.8, H, d, m, -w / 2 + 0.9, H / 2), box(1.8, H, d, m, w / 2 - 0.9, H / 2), box(w, 1.8, d, m, 0, H - 0.9), box(w - 3.6, 1.4, d, m, 0, H * 0.48)];
  },
  "pen-cup": (ctx, w, d, p, item) => {
    const H = item.tall ?? 10;
    const r = Math.min(w, d) / 2;
    const out: THREE.Object3D[] = [cyl(r, r * 0.92, H, ctx.mat(p.body, { rough: 0.5 })), cyl(r * 0.85, r * 0.85, 0.2, ctx.mat("#17181b"), 0, H - 0.5)];
    ["#2563eb", "#111827", "#dc2626", "#16a34a", "#f59e0b"].forEach((c, i) => {
      const a = (i / 5) * Math.PI * 2;
      const top = v(Math.cos(a) * r * 0.9, H + 5 + (i % 2) * 1.5, Math.sin(a) * r * 0.9);
      out.push(rod(v(Math.cos(a) * r * 0.3, 1, Math.sin(a) * r * 0.3), top, 0.35, ctx.mat(c, { rough: 0.5 })));
    });
    return out;
  },
  books: (ctx, w, d, p, item) => {
    const H = item.tall ?? 23;
    const out: THREE.Object3D[] = [];
    const endW = 1.2;
    const endM = ctx.mat(p.body, { rough: 0.4, metal: 0.5 });
    out.push(box(endW, H * 0.7, d * 0.8, endM, -w / 2 + endW / 2, H * 0.35), box(endW, H * 0.7, d * 0.8, endM, w / 2 - endW / 2, H * 0.35));
    const colors = ["#7f1d1d", "#1e3a8a", "#e7e5e4", "#14532d", "#78350f", "#334155", "#a16207", "#57534e"];
    let x = -w / 2 + endW;
    let i = 0;
    while (x < w / 2 - endW - 1.5) {
      const t = Math.min(1.6 + ((i * 7) % 5) * 0.5, w / 2 - endW - x);
      const h = H * (0.82 + ((i * 3) % 4) * 0.06);
      out.push(box(t - 0.1, h, d * (0.85 + (i % 3) * 0.05), ctx.mat(colors[i % colors.length], { rough: 0.8 }), x + t / 2, h / 2));
      x += t;
      i++;
    }
    return out;
  },
  "photo-frame": (ctx, w, _d, p, item) => {
    const H = item.tall ?? 18;
    const frame = new THREE.Group();
    frame.add(box(w, H, 1.4, ctx.mat(p.body, { rough: 0.5 }), 0, H / 2, 0));
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.78, H * 0.78), ctx.art);
    pic.position.set(0, H / 2, 0.72);
    frame.add(pic);
    frame.rotation.x = -0.18; // 뒤로 살짝 기댐
    frame.position.z = 0.8;
    return [frame, rod(v(0, H * 0.55, -0.2), v(0, 0.2, -H * 0.35), 0.3, ctx.mat(p.trim))];
  },
  calendar: (ctx, w, d, _p, item) => {
    const H = item.tall ?? 14;
    const lean = Math.atan(d / 2 / H);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(w, H / Math.cos(lean)), ctx.calendar);
    front.position.set(0, H / 2, d / 4);
    front.rotation.x = -lean;
    const back = box(w, H / Math.cos(lean), 0.3, ctx.mat("#d6d3d1", { rough: 0.8 }), 0, H / 2, -d / 4);
    back.rotation.x = lean;
    return [shadow(front), back, rod(v(-w / 2, H, 0), v(w / 2, H, 0), 0.35, ctx.mat("#52525b", { metal: 0.5 }))];
  },
  earbuds: (ctx, w, d, _p, item) => {
    const H = item.tall ?? 2.5;
    const m = ctx.mat(colorOf(item) === "white" ? "#f4f4f5" : "#2f3034", { rough: 0.25 });
    const shell = shadow(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), m));
    shell.scale.set(w / 2, H / 2, d / 2);
    shell.position.y = H / 2;
    return [shell];
  },
  tumbler: (ctx, w, d, p, item) => {
    const H = item.tall ?? 20;
    const r = Math.min(w, d) / 2;
    return [cyl(r * 0.92, r * 0.85, H - 2.5, ctx.mat(p.body, { rough: 0.35, metal: 0.4 })), cyl(r * 0.95, r * 0.95, 2.5, ctx.mat(p.trim, { rough: 0.5 }), 0, H - 1.25)];
  },
  "desk-fan": (ctx, w, d, p, item) => {
    const H = item.tall ?? 25;
    const m = ctx.mat(p.body, { rough: 0.45 });
    const R = Math.min(w * 0.48, H * 0.36);
    const head = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.6, 12, 48), m);
    head.add(ring);
    for (let i = 0; i < 8; i++) {
      const bar = box(0.25, R * 2, 0.25, m, 0, 0, 0.3);
      bar.rotation.z = (i / 8) * Math.PI;
      head.add(bar);
    }
    head.add(cyl(R * 0.2, R * 0.2, 1.2, ctx.mat(p.trim), 0, 0, 0, 24).rotateX(Math.PI / 2));
    head.position.set(0, H - R, d * 0.05);
    head.rotation.x = -0.12;
    head.traverse((o) => shadow(o));
    return [cyl(Math.min(w, d) * 0.4, Math.min(w, d) * 0.44, 2, m), rod(v(0, 2, 0), v(0, H - R, 0), 1, m), head];
  },
  mouse: (ctx, w, d, p, item) => {
    const simple = mouseShape(w, d, 3.8, ctx.mat(p.body, { rough: 0.4 }), ctx.mat(p === PAL.black ? "#3a3a40" : "#b8b9be", { rough: 0.5, metal: 0.4 }));
    // 매직 마우스·MX 마스터형은 생김새가 많이 달라 단순한 모형으로
    if (/매직|magic|\bmx\b|마스터/i.test(item.name)) return simple;
    return [realModel(ctx, "/_expo/models/mouse.glb", Math.min(w / 6.18, d / 11.64), p, simple)]; // 모델 크기 6.18×11.64
  },
  "mouse-vertical": (ctx, w, d, p) => {
    const dome = shadow(new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), ctx.mat(p.body, { rough: 0.35 })));
    dome.scale.set(w / 2, 7, d / 2);
    dome.rotation.z = -0.25;
    return [dome];
  },
  trackpad: (ctx, w, d, _p, item) => [box(w, 0.7, d, ctx.mat(ALU[colorOf(item)], { rough: 0.3, metal: 0.5 }))],
  laptop: (ctx, w, d, p, item) =>
    item.mount?.kind === "laptop-vertical-stand" ? verticalLaptop(ctx, w, d, item.mount, ctx.mat(p.body, { rough: 0.4, metal: 0.3 })) : laptopOpen(ctx, w, d, p.body, item.mount?.kind === "laptop-stand" ? item.mount : undefined),
  "macbook-open": (ctx, w, d, _p, item) =>
    item.mount?.kind === "laptop-vertical-stand" ? verticalLaptop(ctx, w, d, item.mount, ctx.mat(ALU[colorOf(item)], { rough: 0.35, metal: 0.55 })) : laptopOpen(ctx, w, d, ALU[colorOf(item)], item.mount?.kind === "laptop-stand" ? item.mount : undefined),
  "macbook-closed": (ctx, w, d, _p, item) => {
    const shell = ctx.mat(ALU[colorOf(item)], { rough: 0.35, metal: 0.55 });
    const m = item.mount;
    if (m?.kind === "laptop-vertical-stand") return verticalLaptop(ctx, w, d, m, shell);
    if (m?.kind === "laptop-stand") return laptopOpen(ctx, w, d, ALU[colorOf(item)], m).slice(0, 1);
    return [box(w, 1.5, d, shell)];
  },
  lamp: (ctx, w, d, p) => {
    const m = ctx.mat(p.body, { rough: 0.4, metal: 0.4 });
    const r = Math.min(w, d) * 0.32;
    const head = v(0, 40, Math.min(d, 20) * 0.9);
    const out: THREE.Object3D[] = [cyl(r, r * 1.08, 1.8, m), rod(v(0, 1.8, 0), v(0, 34, -2), 0.8, m), rod(v(0, 34, -2), head, 0.7, m)];
    const shade = shadow(new THREE.Mesh(new THREE.ConeGeometry(5, 6.5, 32, 1, true), ctx.mat(p.body, { rough: 0.5, side: THREE.DoubleSide })));
    shade.position.copy(head).add(v(0, -2, 0));
    const k = glow(ctx.lighting);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(2, 16, 12), ctx.mat("#fff4dc", { emissive: "#ffcf87", emissiveIntensity: 0.3 + k * 2.2 }));
    bulb.position.copy(head).add(v(0, -4.5, 0));
    out.push(shade, bulb, ...spotDown(ctx, "#ffcf87", 260, head.clone().add(v(0, -4, 0)), head.clone().setY(0).add(v(0, 0, 6)), 0.95));
    return out;
  },
  "light-bar": (ctx, w, _d, p) => {
    const bar = rod(v(-w / 2, 1.6, 0), v(w / 2, 1.6, 0), 1.4, ctx.mat(p.body, { rough: 0.35, metal: 0.5 }));
    const k = glow(ctx.lighting);
    const strip = box(w * 0.92, 0.2, 1.2, ctx.mat("#fff8ea", { emissive: "#fff1d6", emissiveIntensity: 0.2 + k * 2 }), 0, 0.25, 0.6);
    strip.castShadow = false;
    return [bar, strip, ...spotDown(ctx, "#fff1d6", 220, v(0, 0, 3), v(0, -60, 30), 0.85)];
  },
  speaker: (ctx, w, d, p) => {
    const h = Math.min(32, Math.max(10, w * 1.55));
    const dark = ctx.mat("#1b1c1f", { rough: 0.6 });
    const out: THREE.Object3D[] = [box(w, h, d, ctx.mat(p.body, { rough: 0.6 }))];
    for (const [r, y] of [[w * 0.32, h * 0.34], [w * 0.13, h * 0.76]] as const) {
      const drv = cyl(r, r, 0.6, dark, 0, y, d / 2, 32);
      drv.rotation.x = Math.PI / 2;
      out.push(drv);
    }
    return out;
  },
  "speaker-stand": (ctx, w, d, p, item) => {
    // 받침판 + 기둥 + 살짝 뒤로 기운 윗판, 윗판 모서리에 고무 패드
    const H = item.tall ?? STAND_TOP;
    const m = ctx.mat(p.body, { rough: 0.5, metal: 0.25 });
    const top = new THREE.Group();
    top.add(box(w * 0.92, 1.2, d * 0.9, m, 0, 0, 0));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) top.add(cyl(0.9, 0.9, 0.5, ctx.mat("#1b1c1f", { rough: 0.9 }), sx * w * 0.32, 0.85, sz * d * 0.32, 16));
    top.position.y = H - 0.6;
    top.rotation.x = -0.06; // 소리가 귀 쪽으로 가도록 앞이 살짝 들림
    const colW = Math.min(w * 0.35, 5);
    return [box(w, 1.2, d, m), box(colW, H - 1.8, colW, m, 0, 1.2 + (H - 1.8) / 2, 0), top];
  },
  soundbar: (ctx, w, d, p) => [box(w, 6.5, d, ctx.mat(p.body, { rough: 0.7 })), box(w * 0.96, 5, 0.2, ctx.mat("#1e1f21", { rough: 0.95 }), 0, 3.25, d / 2)],
  "desk-mat": (ctx, w, d, p) => [box(w, 0.35, d, ctx.mat(p === PAL.black ? "#252528" : "#c8c8cd", { rough: 0.95 }))],
  "mouse-pad": (ctx, w, d, p) => [box(w, 0.35, d, ctx.mat(p === PAL.black ? "#252528" : "#c8c8cd", { rough: 0.95 }))],
  "wrist-rest": (ctx, w, d, p) => [box(w, 2, d, ctx.mat(p.body, { rough: 0.85 }))],
  "notebook-pad": (ctx, w, d) => [box(w, 0.9, d, ctx.mat("#f2efe6", { rough: 0.9 })), box(0.6, 0.95, d, ctx.mat("#3f3f46"), -w / 2 + 0.3, 0.475), rod(v(w * 0.15, 1.3, -d * 0.3), v(w * 0.35, 1.3, d * 0.25), 0.45, ctx.mat("#1f2937"))],
  "monitor-riser": (ctx, w, d, p) => {
    const m = ctx.mat(p.body, { rough: 0.5, metal: 0.3 });
    return [box(w, 1.6, d, m, 0, 9.2), box(2.4, 8.4, d, m, -w / 2 + 1.2, 4.2), box(2.4, 8.4, d, m, w / 2 - 1.2, 4.2)];
  },
  // 모니터 없이 놓은 암: 뒤쪽 클램프에서 앞으로 뻗어 VESA 판이 사용자 쪽을 봄
  "monitor-arm": (ctx, _w, d, p) => armParts(ctx, ARM[p === PAL.black ? "black" : "white"], v(0, 0, -d / 2 + 4), v(-2.5, 20, -d / 2 + d * 0.45), v(0, 30, d / 2 - 5), d / 2 - 1.5),
  "laptop-stand": (ctx, w, d, p) => {
    const m = ctx.mat(ALU[p === PAL.black ? "black" : "white"], { rough: 0.35, metal: 0.6 });
    const t = Math.atan(9 / d);
    const out: THREE.Object3D[] = [];
    for (const sx of [-1, 1]) {
      const rail = shadow(new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, d), m));
      rail.position.set(sx * w * 0.36, 8.5, 0);
      rail.rotation.x = t;
      out.push(rail, box(1.4, 13, 1.4, m, sx * w * 0.36, 6.5, -d / 2 + 1), box(1.4, 4, 1.4, m, sx * w * 0.36, 2, d / 2 - 1));
    }
    return out;
  },
  "laptop-vertical-stand": (ctx, w, d, p) => {
    const m = ctx.mat(ALU[p === PAL.black ? "black" : "white"], { rough: 0.35, metal: 0.6 });
    return [box(w, 2, d, m), box(1, 6, d * 0.9, m, -1.5, 3), box(1, 6, d * 0.9, m, 1.5, 3)];
  },
  "usbc-hub": (ctx, w, d) => [box(w, 1.3, d, ctx.mat("#9ca3af", { rough: 0.35, metal: 0.6 }))],
  "wireless-charger": (ctx, w, d, p) => [cyl(Math.min(w, d) / 2, Math.min(w, d) / 2, 0.9, ctx.mat(p.body, { rough: 0.6 }))],
  "power-strip": (ctx, w, d, p) => {
    const out: THREE.Object3D[] = [box(w, 3.4, d, ctx.mat(p.body, { rough: 0.6 }))];
    const n = Math.max(2, Math.floor(w / 6));
    for (let i = 0; i < n; i++) out.push(cyl(1.4, 1.4, 0.15, ctx.mat("#151618"), -w / 2 + (w / n) * (i + 0.5), 3.45, 0, 20));
    return out;
  },
  "phone-stand": (ctx, w, d, p) => {
    const phone = box(7.2, 15, 0.8, ctx.mat("#1b1c1f", { rough: 0.3 }), 0, 0, 0);
    phone.position.set(0, 8.2, -d * 0.1);
    phone.rotation.x = -0.32;
    return [box(w, 0.8, d, ctx.mat(ALU[p === PAL.black ? "black" : "white"], { rough: 0.35, metal: 0.6 })), phone];
  },
  "tablet-stand": (ctx, w, d, p) => {
    // 가로로 세운 태블릿(위에서 본 폭 = 태블릿 폭) + 작은 받침대
    const tw = w;
    const th = w * 0.7;
    const lean = 0.35; // 뒤로 약 20°
    const bz = d * 0.15; // 태블릿 아래 모서리 위치
    const tab = new THREE.Group();
    tab.add(box(tw, th, 0.65, ctx.mat("#232428", { rough: 0.3 }), 0, th / 2, 0));
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(tw - 1.1, th - 1.1), ctx.screen);
    screen.position.set(0, th / 2, 0.33);
    tab.add(screen);
    tab.position.set(0, 1.4, bz);
    tab.rotation.x = -lean;
    const m = ctx.mat(ALU[p === PAL.black ? "black" : "white"], { rough: 0.35, metal: 0.6 });
    const back = v(0, 1.4 + Math.cos(lean) * th * 0.45, bz - Math.sin(lean) * th * 0.45 - 0.4);
    return [
      tab,
      box(w * 0.55, 0.7, d * 0.6, m, 0, 0.35, -d * 0.05), // 받침
      box(w * 0.5, 1.6, 0.7, m, 0, 0.8, bz + 0.7), // 앞 턱
      rod(v(0, 0.7, -d * 0.25), back, 0.5, m), // 뒤 지지대
    ];
  },
  headphones: (ctx, w, d, p) => {
    const m = ctx.mat(p.body, { rough: 0.55 });
    const R = Math.max(3, w / 2 - 3.5);
    const cz = d * 0.12;
    const band = shadow(new THREE.Mesh(new THREE.TorusGeometry(R, 1.1, 12, 40, Math.PI), m));
    band.rotation.x = -Math.PI / 2;
    band.position.set(0, 1.2, cz);
    const simple = [band, cyl(4, 4, 3.2, m, -R, 1.6, cz), cyl(4, 4, 3.2, m, R, 1.6, cz)];
    // 모델은 세워져 있음(가로 1 × 높이 1.025 × 두께 0.408) → 머리띠가 책상 뒤쪽을 향하게 눕힘
    const s = Math.min(w, d / 1.025);
    return [
      realModel(ctx, HEADPHONES_URL, s, p, simple, (o) => {
        o.rotation.x = -Math.PI / 2;
        o.position.set(0, s * 0.204, s * 0.5125);
      }),
    ];
  },
  "headphone-stand": (ctx, w, d, p) => {
    const m = ctx.mat(p.body, { rough: 0.4, metal: 0.4 });
    const hook = shadow(new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.8, 12, 24, Math.PI), m));
    hook.position.set(0, 26, 0);
    return [cyl(Math.min(w, d) * 0.45, Math.min(w, d) * 0.48, 1.4, m), cyl(0.8, 0.8, 26, m, 0, 13), hook];
  },
  "mic-arm": (ctx, _w, d, p) => {
    const m = ctx.mat(p.body, { rough: 0.4, metal: 0.4 });
    const cz = -d / 2 + 2;
    const elbow = v(0, 30, -d * 0.05);
    const tip = v(0, 28, d / 2 - 4);
    const mic = cyl(2.4, 2.2, 12, ctx.mat("#2b2b30", { rough: 0.6, metal: 0.3 }), tip.x, tip.y - 7, tip.z);
    return [box(6, 5, 6, m, 0, 2.5, cz), rod(v(0, 5, cz), elbow, 0.8, m), rod(elbow, tip, 0.7, m), mic];
  },
  "desk-organizer": (ctx, w, d, p) => {
    const out: THREE.Object3D[] = [box(w, 9, d, ctx.mat(p.body, { rough: 0.7 })), box(w - 1, 0.1, d - 1, ctx.mat("#17181b"), 0, 9.02)];
    const colors = ["#2563eb", "#111827", "#dc2626", "#16a34a"];
    colors.forEach((c, i) => out.push(cyl(0.45, 0.45, 15, ctx.mat(c, { rough: 0.5 }), -w * 0.3 + i * 1.6, 9.5, -d * 0.15 + (i % 2) * 1.4, 12)));
    return out;
  },
  plant: (ctx, w, d, p) => {
    const r = Math.min(w, d) * 0.42;
    const pot = cyl(r, r * 0.8, 10, ctx.mat(p === PAL.black ? "#2a2a2e" : "#e8e6e1", { rough: 0.8 }));
    const leafM = ctx.mat("#3c7a46", { rough: 0.7 });
    const out: THREE.Object3D[] = [pot, cyl(r * 0.95, r * 0.95, 0.4, ctx.mat("#3b2a1e", { rough: 1 }), 0, 9.8)];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const leaf = shadow(new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), i % 2 ? leafM : ctx.mat("#2f6b3a", { rough: 0.7 })));
      leaf.scale.set(2.4, 0.45, 6.5);
      leaf.position.set(Math.cos(a) * 3.2, 15 + (i % 3) * 2.5, Math.sin(a) * 3.2);
      leaf.rotation.set(0, -a + Math.PI / 2, 0);
      leaf.rotateX(-0.9);
      out.push(leaf);
    }
    return [realModel(ctx, "/_expo/models/plant.glb", (r * 2) / 0.474, p, out)]; // 모델 화분 지름 0.474 → 자리 크기에 맞춤
  },
  mug: (ctx, w, d, p) => {
    const r = (Math.min(w, d) / 2) * 0.78;
    const m = ctx.mat(p === PAL.black ? "#26262a" : "#f1f1ef", { rough: 0.35 });
    const handle = shadow(new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.6, 12, 24), m));
    handle.position.set(r + 1.4, 5, 0);
    return [cyl(r, r * 0.95, 9.5, m), cyl(r * 0.9, r * 0.9, 0.2, ctx.mat("#3b2416", { rough: 0.3 }), 0, 8.6), handle];
  },
  clock: (ctx, w, d, p) => {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.86, 4.4), ctx.clock);
    face.position.set(0, 3.2, d / 2 + 0.02);
    return [box(w, 6.4, d, ctx.mat(p.body, { rough: 0.6 })), face];
  },
  humidifier: (ctx, w, d, p) => {
    const r = Math.min(w, d) / 2;
    return [cyl(r * 0.92, r, 18, ctx.mat(p === PAL.black ? "#2a2a2e" : "#eef0f2", { rough: 0.5 })), cyl(r * 0.5, r * 0.5, 0.4, ctx.mat("#9ca3af"), 0, 18.1)];
  },
};

/**
 * 사진 제품을 3D에서 눕힐지(위에서 본 사진) 세울지(정면 사진).
 * 분류 → 이름·사이트 주소 → 사진과 놓인 자리의 비율 순서로 판단
 */
export function photoLiesFlat(item: DeskItem, imgAspect?: number): boolean {
  // 높이를 알면 그걸로: 위에서 본 크기보다 확실히 낮으면 납작한 물건
  if (item.tall) return item.tall <= Math.max(item.width, item.height) * 0.5;
  if (item.category === "keyboard" || item.category === "mouse") return true;
  const g = guessProduct(`${item.name} ${item.site ?? ""} ${item.link ?? ""}`);
  if (g) return FLAT_KINDS.has(g.kind);
  // 자리가 길쭉하고 사진 비율도 그와 비슷하면 위에서 찍은 사진
  const fa = item.width / item.height;
  return !!imgAspect && (fa >= 1.5 || fa <= 0.67) && Math.abs(Math.log(imgAspect / fa)) < 0.3;
}

/** 눕힌 사진의 두께(cm): 입력한 높이, 없으면 키보드는 얇게·마우스는 도톰하게 */
function photoThickness(item: DeskItem) {
  if (item.tall) return item.tall;
  const g = guessProduct(`${item.name} ${item.site ?? ""} ${item.link ?? ""}`);
  const kind = g?.kind ?? (item.category === "mouse" ? "mouse" : item.category === "keyboard" ? "keyboard" : undefined);
  if (kind === "mouse" || kind === "mouse-vertical") return 3.2;
  if (kind === "keyboard" || kind === "keyboard-full" || kind === "macro-pad") return 2;
  if (kind === "desk-mat" || kind === "mouse-pad") return 0.35;
  return 1.4;
}

/** 사진 제품이 3D에서 쓸 모형 종류: 직접 고른 것 → 이름·사이트 주소로 추정 → 분류(마우스·키보드). 모르면 null */
export function photoModelKind(item: DeskItem): ProductKind | null {
  if (item.model) return item.model;
  const g = guessModel(`${item.name} ${item.site ?? ""} ${item.link ?? ""}`);
  if (g) return g;
  if (item.category === "mouse") return "mouse";
  if (item.category === "keyboard") return "keyboard";
  return null;
}

/** 입력한 높이를 모형이 스스로 쓰는 종류 (따로 늘리지 않음) */
const TALL_NATIVE = new Set<ProductKind>([
  "mouse-vertical", "speaker-stand", "generic", "pc-tower", "mini-pc", "audio-interface", "key-light", "mood-light",
  "candle", "desk-shelf", "pen-cup", "books", "photo-frame", "calendar", "earbuds", "tumbler", "desk-fan",
]);

/** 종류별 모형 부품 (사진 제품용: 색은 사진에서 딴 팔레트) */
function modelParts(ctx: ModelCtx, kind: ProductKind, item: DeskItem, w: number, d: number, p: Pal, tone: ItemColor): THREE.Object3D[] {
  const fake: DeskItem = { ...item, kind, color: tone, mount: undefined };
  if (kind === "monitor" || kind === "ultrawide") return monitor(ctx, w, d, p, kind === "ultrawide");
  if (kind === "mouse-vertical") {
    return mouseShape(w, d, item.tall ?? 4, ctx.mat(p.body, { rough: 0.45 }), ctx.mat(p.trim, { rough: 0.4, metal: 0.5 }));
  }
  const build = BUILD[kind];
  return build ? build(ctx, w, d, p, fake) : genericModel(ctx, fake, w, d, p);
}

/** 사진 평균 색 → 모형 팔레트 (밝은 제품은 화이트 계열, 어두운 제품은 블랙 계열 부품과 맞춤) */
function palFromColor(css: string): [Pal, ItemColor] {
  const base = new THREE.Color(css); // sRGB → 선형으로 바뀌므로 밝기는 getHSL로 판단
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const light = hsl.l > 0.55;
  // 아주 어두운 사진 색은 검정 팔레트 정도까지만 어둡게 (새까매서 형태가 안 보이지 않게)
  const srgb = { h: 0, s: 0, l: 0 };
  base.getHSL(srgb, THREE.SRGBColorSpace);
  if (srgb.l < 0.19) {
    base.setHSL(srgb.h, srgb.s, 0.19, THREE.SRGBColorSpace);
    base.getHSL(hsl);
  }
  const shade = (dl: number) => "#" + new THREE.Color().setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + dl))).getHexString();
  return [{ body: "#" + base.getHexString(THREE.SRGBColorSpace), trim: shade(light ? -0.12 : 0.1), key: shade(light ? 0.06 : 0.05), metal: 0.15 }, light ? "white" : "black"];
}

/**
 * 위에서 찍은 사진을 입체로: 사진의 불투명한 부분(제품)에서 테두리까지의 거리를 재서 높이로 바꾼 곡면.
 * 테두리만 둥글고 윗면은 평평한 판 (키보드·패드 등)
 */
function reliefMesh(tex: THREE.Texture, sw: number, sh: number, tall: number, mat: THREE.Material) {
  const img = tex.image as CanvasImageSource & { width: number; height: number };
  const N = 128; // 긴 쪽 칸 수
  const cols = sw >= sh ? N : Math.max(8, Math.round((N * sw) / sh));
  const rows = sw >= sh ? Math.max(8, Math.round((N * sh) / sw)) : N;
  // 사진의 투명도를 격자 크기로 읽기
  const c = document.createElement("canvas");
  c.width = cols + 1;
  c.height = rows + 1;
  const g2 = c.getContext("2d", { willReadFrequently: true });
  if (!g2) return null;
  let px: Uint8ClampedArray;
  try {
    g2.drawImage(img, 0, 0, c.width, c.height);
    px = g2.getImageData(0, 0, c.width, c.height).data;
  } catch {
    return null;
  }
  const W = cols + 1;
  const H = rows + 1;
  // 안쪽 칸까지의 거리(칸 단위): 두 번 훑는 거리 변환 (대각선 1.4)
  const INF = 1e9;
  const dist = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) dist[i] = px[i * 4 + 3] > 90 ? INF : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : dist[y * W + x]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (dist[i]) dist[i] = Math.min(dist[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.4, at(x + 1, y - 1) + 1.4);
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (dist[i]) dist[i] = Math.min(dist[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.4, at(x - 1, y + 1) + 1.4);
    }
  if (!dist.some((v) => v > 0)) return null;
  const cell = sw / cols; // 칸 하나의 실제 길이(cm)
  const bevel = Math.max(0.3, Math.min(tall, 1.2)); // 둥근 테두리 폭(cm)
  const heightAt = (dv: number) => {
    if (dv <= 0) return 0;
    const t = Math.min(1, (dv * cell) / bevel);
    return tall * Math.sqrt(t * (2 - t));
  };

  const geo = new THREE.PlaneGeometry(sw, sh, cols, rows);
  const pos = geo.attributes.position;
  // PlaneGeometry 꼭짓점은 위쪽 줄부터 왼→오 순서 = 사진 좌표와 같음
  const hgt = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) hgt[i] = heightAt(dist[i]);
  // 바닥에 가까울수록 어둡게 (책상과 닿는 곳의 그늘 + 테두리의 밝은 번짐 가리기)
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    pos.setZ(i, hgt[i]);
    const k = 0.35 + 0.65 * Math.min(1, hgt[i] / Math.max(0.3, tall * 0.4));
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = k;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  // 제품 칸과 바로 바깥 한 줄(옆면 바닥)만 남김. 바깥 줄은 가장 가까운 제품 칸의 색을 써서
  // 투명 테두리에 생기는 톱니 모양 없이 옆면이 매끈하게 내려옴
  const uv = geo.attributes.uv;
  const keep = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (dist[i]) {
      keep[i] = 1;
      continue;
    }
    const x = i % W;
    const y = Math.floor(i / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < W && yy < H && dist[yy * W + xx]) {
        keep[i] = 2;
        uv.setXY(i, uv.getX(yy * W + xx), uv.getY(yy * W + xx));
        break;
      }
    }
  }
  // 윤곽선 다듬기: 테두리 꼭짓점(바깥 줄, 그 안쪽 줄)을 같은 줄의 이웃 평균 쪽으로 옮겨 계단 모양을 매끈하게
  const ring = new Uint8Array(W * H); // 1: 바깥 줄, 2: 안쪽 첫 줄
  for (let i = 0; i < W * H; i++) {
    if (keep[i] === 2) ring[i] = 1;
    else if (keep[i] === 1) {
      const x = i % W;
      const y = Math.floor(i / W);
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => keep[(y + dy) * W + (x + dx)] === 2)) ring[i] = 2;
    }
  }
  for (let iter = 0; iter < 4; iter++) {
    const nx = new Float32Array(W * H);
    const ny = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) {
      if (!ring[i]) continue;
      const x = i % W;
      const y = Math.floor(i / W);
      let sx = pos.getX(i);
      let sy = pos.getY(i);
      let n = 1;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          const j = yy * W + xx;
          if ((dx || dy) && xx >= 0 && yy >= 0 && xx < W && yy < H && ring[j] === ring[i]) {
            sx += pos.getX(j);
            sy += pos.getY(j);
            n++;
          }
        }
      nx[i] = sx / n;
      ny[i] = sy / n;
    }
    for (let i = 0; i < W * H; i++) if (ring[i]) pos.setXY(i, nx[i], ny[i]);
  }

  const src = geo.index!.array;
  const index: number[] = [];
  for (let t = 0; t < src.length; t += 3) {
    const [a, b, c] = [src[t], src[t + 1], src[t + 2]];
    if (keep[a] && keep[b] && keep[c] && (keep[a] === 1 || keep[b] === 1 || keep[c] === 1)) index.push(a, b, c);
  }
  geo.setIndex(index);
  geo.computeVertexNormals();
  geo.rotateX(-Math.PI / 2); // 사진 위쪽 = 책상 뒤쪽
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.05;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** 부모의 위치·크기와 상관없이 잰 맨 윗면 높이 */
function localTop(o: THREE.Object3D) {
  const parent = o.parent;
  o.parent = null;
  o.updateMatrixWorld(true);
  const h = new THREE.Box3().setFromObject(o).max.y;
  o.parent = parent;
  o.updateMatrixWorld(true);
  return h;
}

/** 사용자 제품 사진: 위에서 찍은 사진은 책상에 눕혀 두께를 주고, 정면 사진은 세워서(입간판처럼) 표시 */
function photoModel(ctx: ModelCtx, item: DeskItem, w: number, d: number, hangTop?: number): THREE.Object3D[] {
  const g = new THREE.Group();
  const base = box(w, 0.4, d, new THREE.MeshBasicMaterial({ visible: false }));
  base.castShadow = false;
  g.add(base); // 사진을 불러오기 전에도 클릭할 수 있게
  // 3D 모양(종류)을 알면 그 종류의 통일된 모형을 실제 크기·높이로 그리고, 색만 사진에서 가져옴
  const mk = photoModelKind(item);
  if (mk) {
    const holder = new THREE.Group();
    g.add(holder);
    const draw = (p: Pal, tone: ItemColor) => {
      holder.traverse((o) => {
        const geo = (o as THREE.Mesh).geometry;
        if (geo && !geo.userData.shared) geo.dispose();
      });
      holder.clear();
      holder.scale.set(1, 1, 1);
      // 거치대에 걸린 헤드폰은 걸린 모양으로 (높이 맞춤 없음)
      const hanging = hangTop !== undefined && mk === "headphones";
      for (const o of hanging ? hangingHeadphones(ctx, w, p, hangTop) : modelParts(ctx, mk, item, w, d, p, tone)) holder.add(o);
      // 높이를 입력했으면 모형을 그 높이에 맞춤 (스스로 높이를 쓰는 모형은 제외)
      holder.userData.refit = undefined;
      if (!hanging && item.tall && !TALL_NATIVE.has(mk)) {
        const tall = item.tall;
        const refit = () => {
          let h = 0;
          for (const o of holder.children) h = Math.max(h, localTop(o));
          if (h > 0.1) holder.scale.y = tall / h;
        };
        refit();
        holder.userData.refit = refit;
      }
    };
    draw(PAL[colorOf(item)], colorOf(item));
    if (item.imageUrl) {
      ctx.photo(item.imageUrl, (tex) => {
        const c = averageColor(tex);
        if (c) draw(...palFromColor(c));
      });
    }
    return [g];
  }
  if (!item.imageUrl) return [g];
  ctx.photo(item.imageUrl, (tex) => {
    const img = tex.image as { width: number; height: number };
    const aspect = img.height / img.width;
    const top = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.6 });
    if (photoLiesFlat(item, img.width / img.height)) {
      // 사진 윤곽을 따라 솟은 곡면(높이 지도) 위에 사진을 입힘
      const s = Math.min(w, d / aspect);
      const mesh = reliefMesh(tex, s, s * aspect, photoThickness(item), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, vertexColors: true, side: THREE.DoubleSide }));
      if (mesh) g.add(mesh);
    } else {
      // 높이를 알면 그 높이로, 모르면 사진 비율로 세움
      const h = item.tall ?? Math.min(70, w * aspect);
      const pw = h / aspect;
      const plane = shadow(new THREE.Mesh(new THREE.PlaneGeometry(pw, h), top));
      plane.position.set(0, h / 2, 0);
      g.add(plane);
    }
  });
  return [g];
}

function genericModel(ctx: ModelCtx, item: DeskItem, w: number, d: number, p: Pal): THREE.Object3D[] {
  const side = ctx.mat(p.body, { rough: 0.6 });
  const top = ctx.label(item.name, colorOf(item) === "black");
  return [box(w, item.tall ?? 8, d, [side, side, top, side, side, side])];
}

/** 헤드폰 거치대 걸이 맨 윗면 높이(cm). 거치대가 아니면 undefined (사진 제품은 입력한 높이에 맞춰 늘어남) */
const STAND_HOOK_TOP = 26 + 4.5 + 0.8;
export function hookTop(item: DeskItem): number | undefined {
  const kind = item.kind === "photo" ? photoModelKind(item) : item.kind;
  if (kind !== "headphone-stand") return undefined;
  return item.kind === "photo" && item.tall ? item.tall : STAND_HOOK_TOP;
}

/** 헤드폰인지 (사진 제품은 3D 모양 기준) */
export const isHeadphones = (item: DeskItem) => (item.kind === "photo" ? photoModelKind(item) : item.kind) === "headphones";

/** 거치대에 걸린 헤드폰: 머리띠가 걸이 위에 얹히고 이어컵이 양옆으로 늘어짐 (원점 = 거치대 바닥 가운데) */
function hangingHeadphones(ctx: ModelCtx, w: number, p: Pal, top: number): THREE.Object3D[] {
  const m = ctx.mat(p.body, { rough: 0.55 });
  const pad = ctx.mat(p === PAL.white ? "#e4e4e7" : "#252629", { rough: 0.9 });
  const R = Math.max(3, w / 2 - 3.5);
  const cy = top - (R - 1.9); // 머리띠 쿠션 안쪽이 걸이 위에 얹히게
  const band = shadow(new THREE.Mesh(new THREE.TorusGeometry(R, 1.1, 12, 40, Math.PI), m));
  band.position.set(0, cy, 0);
  const cushion = shadow(new THREE.Mesh(new THREE.TorusGeometry(R - 1.2, 0.7, 10, 24, Math.PI * 0.6), pad)); // 머리띠 쿠션
  cushion.position.set(0, cy, 0);
  cushion.rotation.z = Math.PI * 0.2;
  const out: THREE.Object3D[] = [band, cushion];
  for (const sx of [-1, 1]) {
    const yokeEnd = v(sx * R, cy - 2.6, 0);
    out.push(rod(v(sx * R, cy, 0), yokeEnd, 0.7, m)); // 머리띠 → 이어컵 연결부
    const cup = cyl(4, 4, 3.2, m, sx * (R + 0.4), cy - 2.6 - 3.6, 0); // 이어컵 (안쪽을 보게 눕힘)
    cup.rotation.z = Math.PI / 2;
    const ear = cyl(3.6, 3.6, 1.2, pad, sx * (R - 1.6), cy - 2.6 - 3.6, 0); // 귀 쿠션
    ear.rotation.z = Math.PI / 2;
    out.push(cup, ear);
  }
  // 모델의 머리띠 안쪽 높이(0.937)가 걸이 윗면에 오게
  return [realModel(ctx, HEADPHONES_URL, w, p, out, (o) => void (o.position.y = top - w * 0.937))];
}

/** 올린 3D 모델을 제품 자리(가로 w × 깊이 d)에 맞춰 놓음: 비율은 그대로, 바닥 가운데 기준 */
function glbItem(ctx: ModelCtx, url: string, w: number, d: number): THREE.Object3D[] {
  const g = new THREE.Group();
  const base = box(w, 0.4, d, new THREE.MeshBasicMaterial({ visible: false }));
  base.castShadow = false;
  g.add(base); // 불러오기 전에도 클릭할 수 있게
  ctx.glb(url, (src) => {
    const m = src.clone(true);
    const b = new THREE.Box3().setFromObject(m);
    const size = b.getSize(new THREE.Vector3());
    if (size.x <= 0 || size.z <= 0) return;
    m.scale.multiplyScalar(Math.min(w / size.x, d / size.z));
    const fit = new THREE.Box3().setFromObject(m);
    m.position.set(-(fit.min.x + fit.max.x) / 2, -fit.min.y, -(fit.min.z + fit.max.z) / 2);
    g.add(m);
  });
  return [g];
}

/** 물들인 재질: 원본·색마다 한 번만 만들어 같이 씀 */
const tints = new WeakMap<THREE.Material, Map<string, THREE.Material>>();
function tinted(orig: THREE.Material, color: string): THREE.Material {
  let byColor = tints.get(orig);
  if (!byColor) tints.set(orig, (byColor = new Map()));
  let m = byColor.get(color);
  if (!m) byColor.set(color, (m = Object.assign(orig.clone(), { color: new THREE.Color(color) })));
  return m;
}

/**
 * 앱에 넣어 둔 진짜 3D 모델(scale = 모델 1단위가 몇 cm인지, public/_expo/models: 맥 앱은 _expo·assets 밑만 받아 오고, assets는 개발 서버가 못 줌). 다 받기 전이나 못 받으면 코드 모형(fallback)을 보여 줌.
 * 색을 바꿀 부분은 밝은 회색으로 칠해 두고 재질 이름 끝을 _tint로 → 검정·사진에서 뽑은 색으로 물들임.
 * place: 눕히거나 거치대에 거는 등 놓는 자세
 */
function realModel(ctx: ModelCtx, url: string, scale: number, p: Pal, fallback: THREE.Object3D[], place?: (m: THREE.Object3D) => void): THREE.Group {
  const g = new THREE.Group();
  const temp = new THREE.Group();
  temp.add(...fallback);
  g.add(temp);
  ctx.glb(url, (src) => {
    const m = src.clone(true);
    m.scale.multiplyScalar(scale);
    place?.(m);
    if (p !== PAL.white)
      m.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || Array.isArray(mesh.material) || !mesh.material.name.endsWith("_tint")) return;
        mesh.material = tinted(mesh.material, p === PAL.black ? "#3a3a3f" : p.body);
      });
    temp.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    g.remove(temp);
    g.add(m);
    g.parent?.userData.refit?.(); // 높이를 입력한 사진 제품: 새 모양으로 높이를 다시 맞춤
  });
  return g;
}

/** 제품 하나의 3D 모형 (원점 = 제품 바닥 가운데) */
export function buildItem(ctx: ModelCtx, item: DeskItem, opts: { hangTop?: number } = {}): THREE.Group {
  const g = new THREE.Group();
  const w = item.width;
  const d = item.height;
  const p = PAL[colorOf(item)];
  const kind = item.kind ?? "generic";
  let parts: THREE.Object3D[];
  if (item.modelUrl) parts = glbItem(ctx, item.modelUrl, w, d);
  else if (opts.hangTop !== undefined && kind === "headphones") parts = hangingHeadphones(ctx, w, p, opts.hangTop);
  else if (kind === "monitor" || kind === "ultrawide") parts = monitor(ctx, w, d, p, kind === "ultrawide", item.mount?.kind === "monitor-arm" ? item.mount : undefined, item);
  else if (kind === "photo") parts = photoModel(ctx, item, w, d, opts.hangTop);
  else if (kind === "speaker" && item.mount?.kind === "speaker-stand") {
    // 받침대 위에 스피커 (결합한 받침대는 기본 높이)
    const m = item.mount;
    const speaker = new THREE.Group();
    for (const o of BUILD.speaker!(ctx, m.hostWidth, m.hostHeight, p, item)) speaker.add(o);
    speaker.position.y = STAND_TOP;
    speaker.rotation.x = -0.06; // 받침대 윗판처럼 살짝 뒤로
    parts = [...BUILD["speaker-stand"]!(ctx, m.width, m.height, PAL[m.color], { ...item, tall: undefined }), speaker];
  }
  else if (kind === "headphones" && item.mount?.kind === "headphone-stand") {
    const m = item.mount;
    parts = [...BUILD["headphone-stand"]!(ctx, m.width, m.height, PAL[m.color], item), ...hangingHeadphones(ctx, m.hostWidth, p, STAND_HOOK_TOP)];
  }
  else if (BUILD[kind]) parts = BUILD[kind]!(ctx, w, d, p, item);
  else parts = genericModel(ctx, item, w, d, p);
  for (const o of parts) g.add(o);
  return g;
}

/** 다른 제품을 올려놓을 수 있는 제품과 그 윗면 높이 */
export const SUPPORT_TOP: Partial<Record<ProductKind, number>> = { "desk-mat": 0.35, "mouse-pad": 0.35, "monitor-riser": 10, "speaker-stand": 12, "desk-shelf": SHELF_TOP };

/** 이 제품 위에 다른 제품을 올릴 수 있으면 그 윗면 높이 (사진 제품은 3D 모형·입력한 높이 기준), 아니면 undefined */
export function supportTop(item: DeskItem): number | undefined {
  const kind = item.kind === "photo" ? photoModelKind(item) : item.kind;
  if (!kind || SUPPORT_TOP[kind] === undefined) return undefined;
  return kind === "speaker-stand" || kind === "monitor-riser" || kind === "desk-shelf" ? item.tall ?? SUPPORT_TOP[kind] : SUPPORT_TOP[kind];
}

/** 모니터 화면 윗변 높이와 화면 위치(제품 기준) — 라이트바를 올릴 때 씀 */
export function monitorTop(item: DeskItem) {
  const ultra = item.kind === "ultrawide";
  const ph = item.width * (ultra ? 0.43 : 0.575);
  const arm = item.mount?.kind === "monitor-arm";
  const half = isPortrait(item, ultra) ? item.width / 2 : ph / 2;
  return { y: monitorCenterY(item.width, ph, arm ? 14 : 11, item, ultra) + half, z: monitorPanelZ(item.height, arm) };
}

// ── 의자 (방 꾸미기) ──────────────────────────────────────
/** 둥근 모서리 상자 (방석·등받이) */
function softBox(w: number, h: number, d: number, r: number, m: THREE.Material) {
  return shadow(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)), m));
}

/**
 * 의자 모형 (원점 = 바닥 가운데, 앉는 쪽이 -z = 책상 쪽, 등받이가 +z).
 * 사무용: 메시 등받이 + 팔걸이. 게이밍: 높은 버킷 등받이 + 날개 + 헤드레스트.
 */
export function chairModel(mat: ModelCtx["mat"], kind: ChairKind): THREE.Group {
  const g = new THREE.Group();
  const body = mat("#26272b", { rough: 0.7 });
  const frame = mat("#1a1b1e", { rough: 0.45, metal: 0.4 });
  const gaming = kind === "gaming";
  // 다섯 갈래 다리 + 바퀴 + 가스 실린더
  const R = gaming ? 33 : 30;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const tip = v(Math.sin(a) * R, 7, Math.cos(a) * R);
    g.add(rod(v(0, 9, 0), tip, 1.6, frame));
    const wheel = shadow(new THREE.Mesh(new THREE.SphereGeometry(2.6, 14, 10), frame));
    wheel.position.set(tip.x, 2.6, tip.z);
    g.add(wheel);
  }
  g.add(cyl(3.2, 3.2, 4, frame, 0, 9), cyl(2.1, 2.1, 34, frame, 0, 26));
  const seatY = gaming ? 48 : 46;
  if (!gaming) {
    g.add(softBox(50, 7, 48, 3, body).translateY(seatY).translateZ(-1));
    // 메시 등받이: 살짝 뒤로 젖혀짐
    const back = softBox(46, 56, 4, 2, mat("#1f2023", { rough: 0.9 }));
    back.position.set(0, seatY + 36, 24);
    back.rotation.x = 0.16;
    g.add(back, box(6, 4, 26, frame, 0, seatY + 2, 14));
    for (const sx of [-1, 1]) {
      g.add(box(2.2, 18, 2.2, frame, sx * 26, seatY + 9, 2), softBox(6, 3, 24, 1.2, body).translateX(sx * 26).translateY(seatY + 19).translateZ(-1));
    }
  } else {
    const accent = mat("#4f46e5", { rough: 0.6 });
    g.add(softBox(54, 10, 52, 4, body).translateY(seatY));
    for (const sx of [-1, 1]) g.add(softBox(8, 7, 50, 3, body).translateX(sx * 24).translateY(seatY + 7)); // 방석 옆 볼스터
    const back = new THREE.Group();
    back.add(softBox(52, 86, 11, 4, body));
    for (const sx of [-1, 1]) {
      back.add(softBox(9, 62, 15, 4, body).translateX(sx * 23).translateY(-8).translateZ(-3)); // 날개
      back.add(box(2.5, 70, 0.6, accent, sx * 13, -2, -5.8)); // 포인트 줄무늬
    }
    back.add(softBox(26, 12, 7, 3, mat("#1c1c1f", { rough: 0.8 })).translateY(30).translateZ(-8)); // 헤드레스트 쿠션
    back.position.set(0, seatY + 50, 26);
    back.rotation.x = 0.14;
    g.add(back);
    for (const sx of [-1, 1]) {
      g.add(box(2.6, 20, 2.6, frame, sx * 30, seatY + 10, 4), softBox(8, 3.5, 26, 1.4, body).translateX(sx * 30).translateY(seatY + 21));
    }
  }
  return g;
}
