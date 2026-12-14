import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { imageKey } from "@/lib/imageStore";
import { imageProxyUrl } from "@/lib/productLink";
import { FLOOR_MARGIN, type DeskItem, type DeskMaterial, type DeskSize, type FloorKind, type Lighting } from "@/store/useDeskStore";
import { buildItem, chairModel, hookTop, isHeadphones, monitorTop, supportTop, type MatOpts, type ModelCtx } from "./models";
import { artTexture, calendarTexture, clockTexture, deskTexture, floorTexture, labelTexture, screenOffTexture } from "./textures";

/**
 * 책상 3D 보기 (three.js, 웹·맥 앱 전용).
 * 단위 cm. 책상 윗면 가운데가 원점, 오른쪽 +x, 위 +y, 사용자 쪽(2D 화면 아래) +z.
 * 2D 배치를 그대로 옮겨 그리기만 하고(보기 전용), 클릭하면 그 제품을 선택한다.
 */

const DESK_THICK = 3;
const DESK_H = 73; // 바닥에서 상판 윗면까지

const MOOD: Record<Lighting, { bg: string; wall: string; floor: number; hemi: [string, string, number]; sun?: { color: string; power: number; pos: [number, number, number] }; exposure: number; screen: number; fill: number; env: number }> = {
  day: { bg: "#202024", wall: "#cfcac2", floor: 1, hemi: ["#ffffff", "#5b544c", 1.0], sun: { color: "#ffffff", power: 2.4, pos: [-0.5, 1.6, 1.1] }, exposure: 1, screen: 1, fill: 0.5, env: 0.35 },
  evening: { bg: "#160f0c", wall: "#b59c88", floor: 0.8, hemi: ["#ffd9b8", "#3a281c", 0.65], sun: { color: "#ffb27a", power: 1.7, pos: [1.1, 0.8, 0.9] }, exposure: 1.05, screen: 0.8, fill: 0.3, env: 0.22 },
  night: { bg: "#06070b", wall: "#6a6f80", floor: 0.55, hemi: ["#5a6a9c", "#0a0a10", 0.26], exposure: 1.2, screen: 0.45, fill: 0.07, env: 0.08 },
};

export interface Desk3DState {
  desk: DeskSize;
  items: DeskItem[];
  selectedId: string | null;
}

export interface Desk3D {
  update(state: Desk3DState): void;
  resetView(): void;
  dispose(): void;
}

/** 회전한 제품의 책상 위 중심 좌표 (3D) */
const center = (i: DeskItem, desk: DeskSize) => ({ x: i.x + i.width / 2 - desk.width / 2, z: i.y + i.height / 2 - desk.depth / 2 });

/** 점 (px, pz)가 제품 i의 회전된 사각형 안에 있는지 */
function contains(i: DeskItem, desk: DeskSize, px: number, pz: number) {
  const c = center(i, desk);
  const r = (-i.rotation * Math.PI) / 180;
  const dx = px - c.x;
  const dz = pz - c.z;
  const lx = dx * Math.cos(r) - dz * Math.sin(r);
  const lz = dx * Math.sin(r) + dz * Math.cos(r);
  return Math.abs(lx) <= i.width / 2 && Math.abs(lz) <= i.height / 2;
}

/** 접지 그림자를 넣지 않는 납작한 깔개 */
const FLAT_UNDERLAY = new Set(["desk-mat", "mouse-pad", "wrist-rest", "notebook-pad"]);

/** 넓고 납작해서 끌기보다 시점을 돌리려는 경우가 많은 제품: 선택했을 때만 끌어서 옮김 */
const DRAG_WHEN_SELECTED = new Set(["desk-mat", "mouse-pad"]);

export function createDesk3D(
  container: HTMLElement,
  opts: {
    onSelect: (id: string | null) => void;
    /** 3D에서 끌어 옮긴 제품의 새 위치(제품 왼쪽 위 모서리, cm). 결합되면 남는 제품 id를 돌려줌 */
    onMove?: (id: string, x: number, y: number) => string | void;
    /** Shift를 누른 채 끌어 바꾼, 놓인 자리에서 띄운 높이(cm) */
    onLift?: (id: string, lift: number) => void;
  },
): Desk3D {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); // 이미지 저장용으로 그림 유지
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const el = renderer.domElement;
  el.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none";
  container.appendChild(el);

  const scene = new THREE.Scene();
  // 주변 반사: 금속·유리가 비칠 실내 풍경. 세기는 조명별로 낮게(번쩍이지 않게) applyMood에서 정함
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 6000);
  const controls = new OrbitControls(camera, el);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.maxPolarAngle = Math.PI * 0.47; // 책상 밑으로 내려가지 않게
  controls.minDistance = 25;
  controls.screenSpacePanning = true;

  // ── 공용 자원 (다시 그릴 때도 재사용) ──
  const matCache = new Map<string, THREE.Material>();
  const mat = (color: string, o: MatOpts = {}) => {
    const key = `${color}|${o.rough}|${o.metal}|${o.emissive}|${o.emissiveIntensity}|${o.side}`;
    let m = matCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color,
        roughness: o.rough ?? 0.6,
        metalness: o.metal ?? 0,
        emissive: o.emissive ?? "#000000",
        emissiveIntensity: o.emissiveIntensity ?? 1,
        side: o.side ?? THREE.FrontSide,
      });
      m.userData.cached = true;
      matCache.set(key, m);
    }
    return m;
  };
  // 모니터·노트북·태블릿 화면: 꺼진 화면. 검은 유리에 은은한 반사광을 그림으로 얹음 (조명 반사 점이 맺히지 않게 살짝 무광)
  const screenTex = screenOffTexture();
  const screenMat = new THREE.MeshStandardMaterial({ color: "#000000", emissive: "#ffffff", emissiveMap: screenTex, roughness: 0.5, metalness: 0 });
  screenMat.userData.cached = true;
  const clockMat = new THREE.MeshBasicMaterial({ map: clockTexture() });
  clockMat.userData.cached = true;
  const artMat = new THREE.MeshStandardMaterial({ map: artTexture(), roughness: 0.5 });
  artMat.userData.cached = true;
  const calendarMat = new THREE.MeshStandardMaterial({ map: calendarTexture(), roughness: 0.8 });
  calendarMat.userData.cached = true;
  const labelCache = new Map<string, THREE.Material>();
  const photoCache = new Map<string, Promise<THREE.Texture | null>>();
  // 올린 3D 모델: 파일마다 한 번만 읽고, 제품마다 복제해서 씀 (모양·재질은 공유하므로 다시 그릴 때 지우지 않음)
  const glbCache = new Map<string, Promise<THREE.Object3D | null>>();
  const loadGlb = (url: string) => {
    let p = glbCache.get(url);
    if (!p) {
      p = new GLTFLoader()
        .loadAsync(url)
        .then((gltf) => {
          gltf.scene.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = mesh.receiveShadow = true;
            mesh.geometry.userData.shared = true;
            for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.userData.cached = true;
          });
          return gltf.scene;
        })
        .catch(() => null);
      glbCache.set(url, p);
    }
    return p;
  };
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin("anonymous");
  let disposed = false;
  let dirty = true;

  const loadPhoto = (url: string) => {
    let p = photoCache.get(url);
    if (!p) {
      // 다른 사이트 사진은 CORS 때문에 링크 읽기 서버를 거쳐 받음
      const src = url.startsWith("data:") ? url : imageProxyUrl(url);
      p = loader
        .loadAsync(src)
        .then((t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = 8;
          t.userData.shared = true; // 여러 번 다시 그려도 캐시에서 재사용
          return t;
        })
        .catch(() => null);
      photoCache.set(url, p);
    }
    return p;
  };

  // ── 방: 바닥·벽·책상 ──
  const room = new THREE.Group();
  const itemsGroup = new THREE.Group();
  const lights = new THREE.Group();
  scene.add(room, itemsGroup, lights);
  let selection: THREE.BoxHelper | null = null;

  // 바닥 텍스처는 종류별로 한 번만 만들어 두고 바꿔 끼움
  const floorTexes = new Map<FloorKind, THREE.Texture>();
  const floorTexFor = (k: FloorKind) => {
    let t = floorTexes.get(k);
    if (!t) floorTexes.set(k, (t = floorTexture(k)));
    return t;
  };
  // 접지 그림자: 가운데가 진하고 가장자리로 사라지는 원 하나를 모든 제품이 같이 씀
  const contactTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(0,0,0,0.55)");
    grad.addColorStop(0.55, "rgba(0,0,0,0.22)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.userData.shared = true;
    return t;
  })();
  const contactGeo = new THREE.PlaneGeometry(1, 1);
  contactGeo.userData.shared = true;
  const contactMat = new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false, opacity: 0.6 });
  contactMat.userData.cached = true;
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTexFor("wood"), roughness: 0.85 });
  const windowMat = new THREE.MeshBasicMaterial({ color: "#eef4ff" }); // 창밖: 조명별 색은 applyMood
  const wallMat = new THREE.MeshStandardMaterial({ color: "#cfcac2", roughness: 0.95 });
  const trimMat = new THREE.MeshStandardMaterial({ color: "#e9e6e0", roughness: 0.7 });
  // 방: 책상 크기에 맞춘 작은 방 (바닥 + 뒤·양옆 벽). 벽은 안쪽 면만 그려서 밖에서 보면 투명
  const roomParts = new THREE.Group();
  room.add(roomParts);
  function buildRoom(desk: DeskSize) {
    disposeTree(roomParts, true);
    roomParts.clear();
    const W = Math.max(desk.width + 140, 260);
    const Dp = Math.max(desk.depth + 210, 280);
    const H = 240;
    const backZ = -desk.depth / 2 - 8;
    const floorY = -DESK_H;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, Dp), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, floorY, backZ + Dp / 2);
    floor.receiveShadow = true;
    const ft = floorTexFor(desk.floor ?? "wood");
    ft.repeat.set(W / 170, Dp / 170);
    if (floorMat.map !== ft) {
      floorMat.map = ft;
      floorMat.needsUpdate = true;
    }
    floorMat.roughness = desk.floor === "tile" ? 0.45 : desk.floor === "carpet" ? 1 : 0.85;
    const wall = (w: number, x: number, z: number, rotY: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), wallMat);
      m.position.set(x, floorY + H / 2, z);
      m.rotation.y = rotY;
      m.receiveShadow = true;
      const base = new THREE.Mesh(new THREE.BoxGeometry(w, 7, 1.2), trimMat); // 걸레받이
      base.position.set(x, floorY + 3.5, z);
      base.rotation.y = rotY;
      base.translateZ(0.6);
      roomParts.add(m, base);
    };
    wall(W, 0, backZ, 0);
    wall(Dp, -W / 2, backZ + Dp / 2, Math.PI / 2);
    wall(Dp, W / 2, backZ + Dp / 2, -Math.PI / 2);
    roomParts.add(floor);
    if (desk.window) {
      // 왼쪽 벽 창문: 창밖 유리 + 창틀 + 가운데 창살
      const win = new THREE.Group();
      const ww = 110;
      const wh = 120;
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh), windowMat);
      win.add(glass);
      for (const [w, h, x, y] of [[ww + 10, 5, 0, wh / 2 + 2.5], [ww + 10, 7, 0, -wh / 2 - 3.5], [5, wh, -ww / 2 - 2.5, 0], [5, wh, ww / 2 + 2.5, 0], [3, wh, 0, 0]] as const) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, 4), trimMat);
        f.position.set(x, y, 1.5);
        f.castShadow = true;
        win.add(f);
      }
      win.position.set(-W / 2 + 0.3, floorY + 150, backZ + Math.min(Dp * 0.32, 95));
      win.rotation.y = Math.PI / 2;
      roomParts.add(win);
    }
    if (desk.chair) {
      // 책상 앞에 살짝 빼 둔 의자 (방금 일어난 것처럼 조금 돌아감)
      const chair = chairModel(mat, desk.chair);
      chair.position.set(desk.width * 0.06, floorY, desk.depth / 2 + 14); // 방석 앞쪽이 책상 밑으로 들어가게
      chair.rotation.y = -0.12;
      chair.traverse((o) => (o.castShadow = o.receiveShadow = true));
      roomParts.add(chair);
    }
    return Dp;
  }
  let roomDepth = 280;

  let deskKey = "";
  let deskTop: THREE.Mesh | null = null;
  const deskParts = new THREE.Group();
  room.add(deskParts);

  function buildDesk(desk: DeskSize) {
    const key = `${desk.width}x${desk.depth}|${desk.material ?? "oak"}|${desk.floor ?? ""}|${desk.window ? 1 : 0}|${desk.chair ?? ""}`;
    if (key === deskKey) return;
    deskKey = key;
    disposeTree(deskParts);
    deskParts.clear();
    const tex = deskTexture((desk.material ?? "oak") as DeskMaterial);
    const topMat = new THREE.MeshStandardMaterial({ map: tex.map, roughness: 0.62 - tex.sheen * 0.4, metalness: 0 });
    const edgeMat = new THREE.MeshStandardMaterial({ color: tex.edge, roughness: 0.7 });
    deskTop = new THREE.Mesh(new THREE.BoxGeometry(desk.width, DESK_THICK, desk.depth), [edgeMat, edgeMat, topMat, edgeMat, edgeMat, edgeMat]);
    deskTop.position.y = -DESK_THICK / 2;
    deskTop.castShadow = deskTop.receiveShadow = true;
    deskParts.add(deskTop);
    // 다리와 프레임 (검은 금속)
    const legMat = mat("#232427", { rough: 0.4, metal: 0.5 });
    const legH = DESK_H - DESK_THICK;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(4.5, legH, 4.5), legMat);
        leg.position.set(sx * (desk.width / 2 - 5), -DESK_THICK - legH / 2, sz * (desk.depth / 2 - 5));
        leg.castShadow = leg.receiveShadow = true;
        deskParts.add(leg);
      }
    }
    const apron = new THREE.Mesh(new THREE.BoxGeometry(desk.width - 10, 6, 2), legMat);
    apron.position.set(0, -DESK_THICK - 3, -desk.depth / 2 + 6);
    deskParts.add(apron);
    roomDepth = buildRoom(desk);
  }

  // ── 조명 ──
  let moodKey: Lighting | null = null;
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  sun.shadow.radius = 4;
  // 앞쪽(보는 쪽)에서 은은하게 비추는 보조광: 세워진 면(헤드폰·모니터 등)이 새까맣게 묻히지 않게. 그림자 없음
  const fill = new THREE.DirectionalLight();
  fill.position.set(0, 80, 220);
  scene.add(hemi, sun, sun.target, fill);

  /** 벽 색 = 고른 색 × 조명 분위기 (기본 벽 색에 대한 비율로 저녁은 따뜻하게, 밤은 어둡게) */
  const DEFAULT_WALL = new THREE.Color(MOOD.day.wall);
  function paintWall(desk: DeskSize, lighting: Lighting) {
    const tint = new THREE.Color(MOOD[lighting].wall);
    tint.setRGB(tint.r / DEFAULT_WALL.r, tint.g / DEFAULT_WALL.g, tint.b / DEFAULT_WALL.b);
    wallMat.color.set(desk.wall ?? MOOD.day.wall).multiply(tint);
  }

  function applyMood(lighting: Lighting, desk: DeskSize) {
    const m = MOOD[lighting];
    scene.background = new THREE.Color(m.bg);
    scene.fog = new THREE.Fog(m.bg, 450, 900);
    renderer.toneMappingExposure = m.exposure;
    scene.environmentIntensity = m.env;
    screenMat.emissiveIntensity = m.screen; // 어두운 방일수록 화면에 비치는 빛도 약하게
    hemi.color.set(m.hemi[0]);
    hemi.groundColor.set(m.hemi[1]);
    hemi.intensity = m.hemi[2];
    fill.color.set(m.hemi[0]);
    fill.intensity = m.fill;
    paintWall(desk, lighting);
    windowMat.color.set(lighting === "day" ? "#eef4ff" : lighting === "evening" ? "#ffc596" : "#1a2236");
    floorMat.color.setScalar(m.floor);
    const span = Math.max(desk.width, desk.depth) / 2 + 60;
    sun.visible = !!m.sun;
    if (m.sun) {
      sun.color.set(m.sun.color);
      sun.intensity = m.sun.power;
      sun.position.set(m.sun.pos[0] * 150, m.sun.pos[1] * 150, m.sun.pos[2] * 150);
      const cam = sun.shadow.camera;
      cam.left = cam.bottom = -span;
      cam.right = cam.top = span;
      cam.near = 10;
      cam.far = 800;
      cam.updateProjectionMatrix();
    }
  }

  // ── 카메라: 의자에 앉은 눈높이에서 책상 전체가 보이게 ──
  let lastDesk: DeskSize | null = null;
  function resetView() {
    if (!lastDesk) return;
    // 가로는 책상 폭, 세로는 모니터 높이까지(약 60cm) 들어오는 거리 중 먼 쪽
    const tanV = Math.tan((camera.fov * Math.PI) / 360);
    const tanH = tanV * (camera.aspect || 1.5);
    const dist = Math.max((lastDesk.width * 0.56) / tanH, 62 / tanV);
    // 의자가 있으면 등받이 너머로 책상이 보이게 조금 더 위에서 내려다봄
    if (lastDesk.chair) camera.position.set(0, dist * 0.72, dist * 0.69);
    else camera.position.set(0, dist * 0.5, dist * 0.87);
    controls.target.set(0, 10, -lastDesk.depth * 0.05);
    // 방 밖으로 너무 멀어지지 않게 (뒤로는 방 앞쪽 끝까지 정도)
    controls.maxDistance = Math.max(dist * 1.35, Math.min(dist * 2, roomDepth));
    controls.update();
    dirty = true;
  }

  // ── 제품 다시 그리기 ──
  let itemsKey = "";
  let selectedId: string | null = null;
  const itemObjects = new Map<string, THREE.Object3D>();

  function buildItems(desk: DeskSize, items: DeskItem[], lighting: Lighting) {
    // 사진·3D 모델 같은 큰 data URL은 내용 지문으로 바꿔 비교 (바뀔 때마다 수 MB를 문자열로 만들지 않게)
    const key = JSON.stringify([desk.width, desk.depth, lighting, items], (_k, v) => (typeof v === "string" && v.length > 2048 ? imageKey(v) : v));
    if (key === itemsKey) return;
    itemsKey = key;
    disposeTree(itemsGroup);
    itemsGroup.clear();
    itemObjects.clear();

    const ctx: ModelCtx = {
      lighting,
      mat,
      screen: screenMat,
      clock: clockMat,
      art: artMat,
      calendar: calendarMat,
      label: (text, dark) => {
        const k = `${text}|${dark}`;
        let m = labelCache.get(k);
        if (!m) {
          m = new THREE.MeshStandardMaterial({ map: labelTexture(text, dark), roughness: 0.7 });
          m.userData.cached = true;
          labelCache.set(k, m);
        }
        return m;
      },
      glb: (url, onReady) => {
        void loadGlb(url).then((m) => {
          if (m && !disposed && itemsKey === key) {
            onReady(m);
            selection?.update(); // 선택 테두리를 새 모양 크기에 맞춤
            dirty = true;
          }
        });
      },
      photo: (url, onReady) => {
        void loadPhoto(url).then((t) => {
          if (t && !disposed && itemsKey === key) {
            onReady(t);
            dirty = true;
          }
        });
      },
      shadowLights: { count: 0 },
    };

    // 받침(데스크 매트·모니터 받침대) 위에 놓인 제품은 그 높이만큼 올림. 받침끼리는 낮은 것 위에 높은 것
    // 2D에서 받침보다 뒤(아래)로 보낸 제품은 받침 밑에 둠: 배열 앞쪽일수록 아래에 그려짐
    const order = new Map(items.map((x, k) => [x.id, k]));
    const liftOf = (i: DeskItem) => i.lift ?? 0;
    const topOf = (i: DeskItem) => supportTop(i) ?? 0;
    const supports = items.filter((i) => supportTop(i) !== undefined).sort((a, b) => topOf(a) - topOf(b));
    const supportBase = new Map<string, number>();
    const restOn = (i: DeskItem, pool: DeskItem[]) => {
      const c = center(i, desk);
      let base = 0;
      for (const s of pool) {
        if (s.id === i.id || order.get(s.id)! > order.get(i.id)! || !contains(s, desk, c.x, c.z)) continue;
        base = Math.max(base, (supportBase.get(s.id) ?? 0) + liftOf(s) + topOf(s));
      }
      return base;
    };
    for (const s of supports) supportBase.set(s.id, restOn(s, supports.filter((x) => topOf(x) < topOf(s))));
    // 모니터 암은 책상 가장자리에 클램프로 고정하므로 받침대·선반이 겹쳐 있어도 책상 위에 섬
    const clampsToDesk = (i: DeskItem) => i.kind === "monitor-arm" || i.mount?.kind === "monitor-arm";
    // 놓인 높이 + 3D에서 띄운 높이 (클램프 고정 장비는 띄우지 않음)
    // 가운데가 책상 밖(둘레 바닥)이면 바닥에 놓음
    const onFloor = (i: DeskItem) => {
      const c = center(i, desk);
      return Math.abs(c.x) > desk.width / 2 || Math.abs(c.z) > desk.depth / 2;
    };
    const baseOf = (i: DeskItem) => (clampsToDesk(i) ? 0 : onFloor(i) ? -DESK_H + liftOf(i) : (supportBase.get(i.id) ?? restOn(i, supports)) + liftOf(i));
    const monitors = items.filter((i) => i.kind === "monitor" || i.kind === "ultrawide");
    const stands = items.filter((i) => hookTop(i) !== undefined);

    for (const item of items) {
      const c = center(item, desk);
      // 결합하지 않은 헤드폰(사진 제품 등)을 거치대 위에 놓으면 걸이에 걸린 모양으로, 거치대 자리·방향에 맞춰 둠
      const stand = isHeadphones(item) && !item.mount ? stands.find((s) => contains(s, desk, c.x, c.z)) : undefined;
      const obj = buildItem(ctx, item, { hangTop: stand && hookTop(stand) });
      obj.position.set(c.x, baseOf(item), c.z);
      obj.rotation.y = (-item.rotation * Math.PI) / 180;
      if (stand) {
        const sc = center(stand, desk);
        obj.position.set(sc.x, baseOf(stand), sc.z);
        obj.rotation.y = (-stand.rotation * Math.PI) / 180;
      }

      // 라이트바: 겹친 모니터 위에 올림
      if (item.kind === "light-bar" || item.kind === "webcam") {
        const host = monitors.find((m) => contains(m, desk, c.x, c.z));
        if (host) {
          const mc = center(host, desk);
          const t = monitorTop(host);
          const r = (-host.rotation * Math.PI) / 180;
          obj.position.set(mc.x + Math.sin(r) * t.z, baseOf(host) + t.y, mc.z + Math.cos(r) * t.z);
          obj.rotation.y = r;
        }
      }
      obj.traverse((o) => (o.userData.itemId = item.id));
      itemsGroup.add(obj);
      itemObjects.set(item.id, obj);
      // 바닥에 닿은 제품 밑의 부드러운 접지 그림자 (떠 보이지 않게). 띄웠거나 걸었거나 납작한 깔개는 제외
      if (!item.lift && !stand && !FLAT_UNDERLAY.has(item.kind ?? "") && item.kind !== "light-bar" && item.kind !== "webcam") {
        obj.updateMatrixWorld(true); // 방금 만든 제품이라 위치가 아직 반영 안 됨
        const b = new THREE.Box3().setFromObject(obj);
        if (b.max.y - obj.position.y > 1) {
          const blob = new THREE.Mesh(contactGeo, contactMat);
          blob.rotation.x = -Math.PI / 2;
          blob.scale.set((b.max.x - b.min.x) * 1.2, (b.max.z - b.min.z) * 1.2, 1);
          blob.position.set((b.min.x + b.max.x) / 2, obj.position.y + 0.06, (b.min.z + b.max.z) / 2);
          blob.renderOrder = -1;
          itemsGroup.add(blob);
        }
      }
    }
    markSelection();
  }

  function markSelection() {
    if (selection) {
      scene.remove(selection);
      selection.geometry.dispose();
      (selection.material as THREE.Material).dispose();
      selection = null;
    }
    const obj = selectedId ? itemObjects.get(selectedId) : undefined;
    if (obj) {
      selection = new THREE.BoxHelper(obj, 0x818cf8);
      scene.add(selection);
    }
    dirty = true;
  }

  // ── 클릭으로 선택, 제품을 끌어서 옮기기 (빈 곳을 끌면 시점 돌리기) ──
  const ray = new THREE.Raycaster();
  let currentItems: DeskItem[] = [];
  let down: { x: number; y: number } | null = null;
  let drag: {
    id: string; item: DeskItem; obj: THREE.Object3D; plane: THREE.Plane; offset: THREE.Vector3; moved: boolean; pointerId: number;
    /** Shift+끌기: 위아래로만 움직임. 화면 1px당 cm, 시작 높이 */
    vertical?: { cmPerPx: number; startY: number; startLift: number; lift: number };
  } | null = null;
  const aim = (e: PointerEvent) => {
    const rect = el.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
  };
  const pickId = (e: PointerEvent) => {
    aim(e);
    // 나중에 불러온 모델(.glb)의 조각에는 itemId가 없으므로 부모까지 거슬러 찾음
    for (const h of ray.intersectObjects(itemsGroup.children, true)) {
      for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (o.userData.itemId) return o.userData.itemId as string;
    }
    return null;
  };
  const draggable = (id: string | null) => {
    const item = id ? currentItems.find((i) => i.id === id) : undefined;
    if (!item || !opts.onMove) return undefined;
    return !DRAG_WHEN_SELECTED.has(item.kind ?? "") || id === selectedId ? item : undefined;
  };
  // OrbitControls보다 먼저 받아야 제품을 잡았을 때 시점이 돌아가지 않음 (capture)
  const onDown = (e: PointerEvent) => {
    down = { x: e.clientX, y: e.clientY };
    if (e.button !== 0 || !lastDesk) return;
    const id = pickId(e);
    const item = draggable(id);
    const obj = id ? itemObjects.get(id) : undefined;
    if (!item || !obj) return;
    // 제품이 놓인 높이의 수평면 위에서 움직임
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -obj.position.y);
    const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (!p) return;
    drag = { id: item.id, item, obj, plane, offset: obj.position.clone().sub(p), moved: false, pointerId: e.pointerId };
    // 모니터 암은 책상에 고정하므로 띄우지 않음
    if (e.shiftKey && opts.onLift && item.kind !== "monitor-arm" && item.mount?.kind !== "monitor-arm") {
      const dist = camera.position.distanceTo(obj.position);
      const cmPerPx = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / el.getBoundingClientRect().height;
      const startLift = item.lift ?? 0;
      drag.vertical = { cmPerPx, startY: obj.position.y, startLift, lift: startLift };
    }
    controls.enabled = false;
    try {
      el.setPointerCapture(e.pointerId); // 캔버스 밖으로 끌어도 계속 따라오게
    } catch {
      // 포인터 캡처를 못 해도 캔버스 안에서는 동작
    }
  };
  const onPointerMove = (e: PointerEvent) => {
    if (drag && lastDesk) {
      if (!drag.moved && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 4) return;
      if (drag.vertical && down) {
        const v = drag.vertical;
        v.lift = THREE.MathUtils.clamp(v.startLift + (down.y - e.clientY) * v.cmPerPx, 0, 150);
        drag.obj.position.y = v.startY - v.startLift + v.lift;
        drag.moved = true;
        if (selection && selectedId === drag.id) selection.update();
        el.style.cursor = "ns-resize";
        dirty = true;
        return;
      }
      aim(e);
      const p = ray.ray.intersectPlane(drag.plane, new THREE.Vector3());
      if (!p) return;
      p.add(drag.offset);
      // 가운데가 책상 밖으로 나가지 않게 (정확한 맞춤은 저장할 때 스토어가 함)
      p.x = THREE.MathUtils.clamp(p.x, -lastDesk.width / 2 - FLOOR_MARGIN, lastDesk.width / 2 + FLOOR_MARGIN);
      p.z = THREE.MathUtils.clamp(p.z, -lastDesk.depth / 2, lastDesk.depth / 2 + FLOOR_MARGIN);
      drag.obj.position.x = p.x;
      drag.obj.position.z = p.z;
      drag.moved = true;
      if (selection && selectedId === drag.id) selection.update();
      el.style.cursor = "grabbing";
      dirty = true;
      return;
    }
    // 마우스를 올리면 옮길 수 있는 제품 위에서 손 모양
    if (e.buttons === 0 && e.pointerType === "mouse") el.style.cursor = draggable(pickId(e)) ? "grab" : "";
  };
  const endDrag = () => {
    if (!drag) return;
    try {
      el.releasePointerCapture(drag.pointerId);
    } catch {
      // 이미 놓인 경우
    }
    controls.enabled = true;
    el.style.cursor = "";
    const d = drag;
    drag = null;
    return d;
  };
  const onUp = (e: PointerEvent) => {
    const d = endDrag();
    if (d) {
      down = null;
      if (d.moved && d.vertical && opts.onLift) {
        opts.onLift(d.id, Math.round(d.vertical.lift * 10) / 10);
        opts.onSelect(d.id);
      } else if (d.moved && lastDesk && opts.onMove) {
        const x = d.obj.position.x + lastDesk.width / 2 - d.item.width / 2;
        const y = d.obj.position.z + lastDesk.depth / 2 - d.item.height / 2;
        const id = opts.onMove(d.id, x, y) || d.id;
        opts.onSelect(id);
      } else opts.onSelect(d.id);
      return;
    }
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    down = null;
    opts.onSelect(pickId(e));
  };
  const onCancel = () => {
    const d = endDrag();
    if (d) dirty = true; // 취소되면 다음 갱신 때 원래 자리로 그려짐
  };
  el.addEventListener("pointerdown", onDown, { capture: true });
  el.addEventListener("pointermove", onPointerMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onCancel);

  // ── 확대·축소: 트랙패드 핀치는 손가락 벌린 만큼, 스크롤·휠은 부드럽게. 포인터가 가리키는 곳을 향해 ──
  // (OrbitControls 기본 휠 확대는 핀치에 둔하고 항상 책상 가운데로만 다가감)
  const zoomAt = (factor: number, clientX: number, clientY: number) => {
    const offset = camera.position.clone().sub(controls.target);
    const len = offset.length();
    const next = THREE.MathUtils.clamp(len * factor, controls.minDistance, controls.maxDistance);
    const f = next / len;
    if (Math.abs(f - 1) < 1e-4) return;
    // 포인터 아래 점을 기준으로 카메라와 시점 중심을 함께 당기거나 밂 → 그 점이 포인터 아래에 그대로 남음
    const rect = el.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), camera);
    // 기준점: 포인터가 가리키는 실제 표면(책상·제품·바닥), 없으면 시점 중심과 같은 깊이의 점
    const hit = ray.intersectObjects(scene.children, true).find((h) => (h.object as THREE.Mesh).isMesh);
    const viewDir = camera.getWorldDirection(new THREE.Vector3());
    const pivot = hit ? hit.point.clone() : ray.ray.at(len / Math.max(0.2, ray.ray.direction.dot(viewDir)), new THREE.Vector3());
    const target = controls.target.clone().sub(pivot).multiplyScalar(f).add(pivot);
    // 시점 중심이 방 밖으로 빠지지 않게 책상 근처로 제한
    if (lastDesk) {
      target.x = THREE.MathUtils.clamp(target.x, -lastDesk.width / 2 - 30, lastDesk.width / 2 + 30);
      target.z = THREE.MathUtils.clamp(target.z, -lastDesk.depth / 2 - 20, lastDesk.depth / 2 + 30);
    }
    target.y = THREE.MathUtils.clamp(target.y, 0, 60);
    controls.target.copy(target);
    camera.position.copy(target).add(offset.multiplyScalar(f));
    dirty = true;
  };
  let lastPinchWheel = 0;
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation(); // OrbitControls 기본 휠 확대는 쓰지 않음
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
    // 핀치(브라우저가 ctrl+휠로 보냄): 손가락 배율과 같게. 두 손가락 스크롤·마우스 휠: 한 칸(100)에 약 16%
    if (e.ctrlKey) lastPinchWheel = performance.now();
    zoomAt(Math.exp(THREE.MathUtils.clamp(dy, -200, 200) * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
  };
  // 사파리 핀치는 휠 대신 gesture 이벤트로 옴
  let gestureScale = 1;
  type GestureEv = Event & { scale: number; clientX: number; clientY: number };
  const onGestureStart = (e: Event) => {
    e.preventDefault();
    gestureScale = 1;
  };
  const onGestureChange = (e: Event) => {
    e.preventDefault();
    const g = e as GestureEv;
    if (performance.now() - lastPinchWheel < 300 || !g.scale) return; // ctrl+휠도 오는 브라우저는 그쪽으로 처리
    zoomAt(gestureScale / g.scale, g.clientX, g.clientY);
    gestureScale = g.scale;
  };
  el.addEventListener("wheel", onWheel, { passive: false, capture: true });
  el.addEventListener("gesturestart", onGestureStart);
  el.addEventListener("gesturechange", onGestureChange);

  // ── 크기 맞춤·그리기 ──
  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  let raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const moved = controls.update();
    if (moved || dirty) {
      dirty = false;
      renderer.render(scene, camera);
    }
  };
  loop();

  return {
    update({ desk, items, selectedId: sel }) {
      const first = !lastDesk;
      const resized = lastDesk && (lastDesk.width !== desk.width || lastDesk.depth !== desk.depth || lastDesk.chair !== desk.chair); // 의자를 넣거나 빼도 시점을 다시 맞춤
      lastDesk = desk;
      const lighting = desk.lighting ?? "day";
      buildDesk(desk);
      if (lighting !== moodKey || resized || first) {
        moodKey = lighting;
        applyMood(lighting, desk);
      }
      paintWall(desk, lighting); // 벽 색만 바뀐 경우
      currentItems = items;
      buildItems(desk, items, lighting);
      if (sel !== selectedId) {
        selectedId = sel;
        markSelection();
      }
      if (first || resized) resetView();
      dirty = true;
    },
    resetView,
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("pointerdown", onDown, { capture: true });
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onCancel);
      el.removeEventListener("wheel", onWheel, { capture: true });
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
      controls.dispose();
      disposeTree(scene);
      for (const m of [...matCache.values(), ...labelCache.values(), screenMat, clockMat, artMat, calendarMat]) disposeMaterial(m, true);
      for (const p of photoCache.values()) void p.then((t) => t?.dispose());
      for (const p of glbCache.values())
        void p.then((m) =>
          m?.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.geometry.dispose();
            for (const x of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) disposeMaterial(x, true);
          }),
        );
      for (const t of floorTexes.values()) t.dispose();
      windowMat.dispose();
      envTex.dispose();
      pmrem.dispose();
      contactTex.dispose();
      contactGeo.dispose();
      contactMat.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // 2D↔3D를 여러 번 바꿔도 WebGL 컨텍스트가 쌓이지 않게
      el.remove();
    },
  };
}

function disposeMaterial(m: THREE.Material, force = false) {
  if (m.userData.cached && !force) return;
  const s = m as THREE.MeshStandardMaterial;
  // 사진 텍스처는 캐시가 관리하므로 여기서 지우지 않음 (상판·라벨 등 직접 만든 것만)
  if (force || !s.map?.userData.shared) s.map?.dispose?.();
  s.emissiveMap?.dispose?.();
  m.dispose();
}

/** 다시 그리기 전에 GPU 자원 정리 (캐시된 재질·사진은 남김) */
function disposeTree(root: THREE.Object3D, keepMaterials = false) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData.shared) mesh.geometry.dispose();
    if (keepMaterials) return;
    const m = mesh.material;
    if (Array.isArray(m)) m.forEach((x) => disposeMaterial(x));
    else if (m) disposeMaterial(m);
  });
}
