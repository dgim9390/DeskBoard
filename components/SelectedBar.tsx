import { createElement, useEffect, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CATEGORY_LABEL } from "@/data/catalog";
import { isCutout, removeBackground } from "@/lib/cutout";
import { guessModel, MODEL_CHOICES } from "@/lib/productLink";
import { pickModelFile } from "@/lib/modelFile";
import { toast } from "@/lib/toast";
import { MIN_ITEM_CM, defaultColor, findPartner, reorderTarget, useDeskStore, type DeskItem, type ItemColor, type ItemPose } from "@/store/useDeskStore";
import { SizeFields } from "./SizeFields";

const COLORS: { value: ItemColor; label: string; fill: string }[] = [
  { value: "black", label: "블랙", fill: "#18181b" },
  { value: "white", label: "화이트", fill: "#f4f4f5" },
];

function Chip({ icon, label, onPress, disabled }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      className={`mr-2 flex-row items-center rounded-lg border border-zinc-700 px-2.5 py-1.5 ${disabled ? "opacity-35" : "active:bg-zinc-800"}`}
    >
      <Ionicons name={icon} size={14} color="#b6b8bd" />
      <Text className="ml-1 text-xs text-zinc-300">{label}</Text>
    </Pressable>
  );
}

interface Props {
  item: DeskItem;
  /** 삭제 (되돌리기 알림은 부모가) */
  onDelete: () => void;
  onDuplicate: () => void;
  /** 결합으로 선택 대상 id가 바뀔 때 */
  onSelect: (id: string) => void;
  /** 오른쪽 패널: 더보기 없이 다 펼쳐 둠 */
  panel?: boolean;
}

/** 모니터 각도·높이 조절: − 값 + (값은 직접 입력도 됨) */
function Stepper({ label, value, min, max, unit = "°", slider, onChange }: { label: string; value: number; min: number; max: number; unit?: string; slider?: boolean; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Math.round(Number(text));
    if (Number.isFinite(n) && text.trim() !== "") onChange(Math.min(max, Math.max(min, n)));
    else setText(String(value));
  };
  const btn = (icon: "remove" | "add", next: number, disabled: boolean) => (
    <Pressable
      onPress={() => onChange(next)}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${icon === "add" ? "늘리기" : "줄이기"}`}
      className={`h-7 w-7 items-center justify-center rounded-md ${disabled ? "opacity-35" : "active:bg-zinc-800"}`}
    >
      <Ionicons name={icon} size={14} color="#b6b8bd" />
    </Pressable>
  );
  const stepper = (
    <View className="mr-2 flex-row items-center rounded-lg border border-zinc-700 px-1">
      {btn("remove", Math.max(min, value - 1), value <= min)}
      {!slider && <Text className="ml-1 text-xs text-zinc-400">{label}</Text>}
      <TextInput
        value={text}
        onChangeText={setText}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="numbers-and-punctuation"
        selectTextOnFocus
        accessibilityLabel={`${label} ${unit === "°" ? "각도" : unit}`}
        className="mx-1 rounded bg-zinc-950 px-1 py-0.5 text-center text-xs text-zinc-100"
        style={{ width: 34 }}
      />
      <Text className="mr-1 text-xs text-zinc-400">{unit}</Text>
      {btn("add", Math.min(max, value + 1), value >= max)}
    </View>
  );
  if (!slider) return stepper;
  return (
    <View>
      <View className="flex-row items-center">
        <Text className="flex-1 text-sm text-zinc-300">{label}</Text>
        {stepper}
      </View>
      {Platform.OS === "web" &&
        createElement("input", {
          type: "range",
          min,
          max,
          value,
          "aria-label": `${label} 막대`,
          onChange: (e: { target: { value: string } }) => onChange(Number(e.target.value)),
          style: { width: "100%", height: 24, margin: "4px 0 0", accentColor: "#a9c0ff" },
        })}
    </View>
  );
}

/** 선택한 장비의 색상 / 크기(cm) 입력 / 회전 / 삭제 / 앞뒤 배치 / 결합·분리 */
export function SelectedBar({ item, onDelete, onDuplicate, onSelect, panel }: Props) {
  const updateItemSize = useDeskStore((s) => s.updateItemSize);
  const updateItemRotation = useDeskStore((s) => s.updateItemRotation);
  const setItemColor = useDeskStore((s) => s.setItemColor);
  const detachMount = useDeskStore((s) => s.detachMount);
  const mountNearest = useDeskStore((s) => s.mountNearest);
  const reorder = useDeskStore((s) => s.reorder);
  const setPose = (pose: ItemPose) => useDeskStore.getState().setItemPose(item.id, pose);
  const isMonitor = item.kind === "monitor" || item.kind === "ultrawide";
  // 3D 모델 파일(.glb)을 올리면 3D 보기에서 이 제품 자리에 그 모양으로 보임
  const uploadModel = async () => {
    const r = await pickModelFile();
    if (!r) return;
    if (r.error || !r.url)
      return toast(r.error ?? "파일을 읽지 못했어요", {
        icon: "alert-circle-outline",
      });
    setPose({ modelUrl: r.url });
    toast("3D 모델을 올렸어요. 3D 보기에서 확인해 보세요", {
      icon: "cube-outline",
      action: {
        label: "되돌리기",
        onPress: () => useDeskStore.getState().undo(),
      },
    });
  };
  const [cutting, setCutting] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    // 다른 제품을 고르면 목록·더보기 닫기
    setModelOpen(false);
    setMoreOpen(false);
  }, [item.id]);
  const deskItems = useDeskStore((s) => s.deskItems);
  const partner = findPartner(deskItems, item);
  const canForward = reorderTarget(deskItems, item.id, "forward") >= 0;
  const canBackward = reorderTarget(deskItems, item.id, "backward") >= 0;
  const color = item.color ?? defaultColor(item.kind);

  // 사진 제품의 3D 모양: 직접 고른 것, 아니면 이름으로 추정한 것(자동)
  const autoModel =
    item.kind === "photo"
      ? (guessModel(`${item.name} ${item.site ?? ""} ${item.link ?? ""}`) ?? (item.category === "mouse" ? "mouse" : item.category === "keyboard" ? "keyboard" : null))
      : null;
  const modelLabel = (k: string | null | undefined) => MODEL_CHOICES.find((m) => m.kind === k)?.label;
  const modelText = item.model ? modelLabel(item.model) : autoModel ? `자동(${modelLabel(autoModel)})` : "사진 입체";

  // 예전에 넣은 사진(배경 있음)도 나중에 배경을 지울 수 있게
  const canCut = item.kind === "photo" && !!item.imageUrl && !isCutout(item.imageUrl);
  const cutBackground = async () => {
    if (!item.imageUrl || cutting) return;
    setCutting(true);
    const r = await removeBackground(item.imageUrl);
    setCutting(false);
    if (r.ok && r.dataUrl) {
      useDeskStore.getState().setItemImage(item.id, r.dataUrl);
      toast("배경을 지웠어요", {
        icon: "cut-outline",
        action: {
          label: "되돌리기",
          onPress: () => useDeskStore.getState().undo(),
        },
      });
    } else
      toast(r.reason ?? "배경을 지우지 못했어요", {
        icon: "alert-circle-outline",
      });
  };

  const iconBtn = (icon: React.ComponentProps<typeof Ionicons>["name"], label: string, onPress: () => void, cls: string, color: string) => (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={label} className={`ml-1.5 h-9 w-9 items-center justify-center rounded-lg ${cls}`}>
      <Ionicons name={icon} size={18} color={color} />
    </Pressable>
  );

  // 사진으로 표시하는 제품은 색상 선택 없음
  const swatches =
    item.kind !== "photo" &&
    COLORS.map((c) => (
      <Pressable
        key={c.value}
        onPress={() => setItemColor(item.id, c.value)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`${c.label} 색상`}
        accessibilityState={{ selected: color === c.value }}
        className="ml-1 h-8 w-8 items-center justify-center rounded-full"
        style={{
          borderWidth: 2,
          borderColor: color === c.value ? "#a9c0ff" : "transparent",
        }}
      >
        <View
          className="h-5 w-5 rounded-full"
          style={{
            backgroundColor: c.fill,
            borderWidth: 1,
            borderColor: "#7d8089",
          }}
        />
      </Pressable>
    ));
  // 지금 할 수 있는 일만 바로 보이게: 결합 · 분리 · 내려놓기
  const mountChips = (item.mount || partner || !!item.lift) && (
    <View className="mt-2 flex-row items-center" style={{ flexWrap: "wrap", rowGap: 6 }}>
      {item.mount ? (
        <Chip icon="unlink" label={`${item.mount.name} 분리`} onPress={() => detachMount(item.id)} />
      ) : partner ? (
        <Chip icon="link" label={`${partner.host.id === item.id ? partner.acc.name : partner.host.name}에 결합`} onPress={() => onSelect(mountNearest(item.id))} />
      ) : null}
      {!!item.lift && <Chip icon="arrow-down-circle-outline" label={`내려놓기 (${item.lift}cm 띄움)`} onPress={() => setPose({ lift: undefined })} />}
    </View>
  );
  const sizeFields = (
    <SizeFields
      w={item.width}
      h={item.height}
      min={{ w: MIN_ITEM_CM, h: MIN_ITEM_CM }}
      onChange={(w, h) => updateItemSize(item.id, w, h)}
      resetKey={item.id}
      // 사진·상자 제품은 3D 모양을 알 수 없어 높이를 직접 정할 수 있게
      tall={
        item.kind === "photo" || item.kind === "generic"
          ? {
              value: item.tall,
              onChange: (v) => useDeskStore.getState().setItemTall(item.id, v),
            }
          : undefined
      }
    />
  );
  const extraChips = (
    <>
      <Chip icon="arrow-down" label="뒤로" onPress={() => reorder(item.id, "backward")} disabled={!canBackward} />
      <Chip icon="arrow-up" label="앞으로" onPress={() => reorder(item.id, "forward")} disabled={!canForward} />
      {item.kind === "photo" && <Chip icon="cube-outline" label={`3D: ${modelText}`} onPress={() => setModelOpen((v) => !v)} />}
      {canCut && <Chip icon="cut-outline" label={cutting ? "지우는 중…" : "배경 지우기"} onPress={cutBackground} disabled={cutting} />}
      {item.link && <Chip icon="open-outline" label="제품 페이지" onPress={() => Linking.openURL(item.link!)} />}
      {item.modelUrl && <Chip icon="cube-outline" label="3D 모델 바꾸기" onPress={uploadModel} />}
      {item.modelUrl && <Chip icon="close-circle-outline" label="3D 모델 지우기" onPress={() => setPose({ modelUrl: undefined })} />}
    </>
  );
  const poseControls = (
    <>
      {item.kind === "monitor" && (
        <Chip icon="phone-portrait-outline" label={item.pivot ? "가로로 돌리기" : "세로로 돌리기 (피벗)"} onPress={() => setPose({ pivot: !item.pivot || undefined })} />
      )}
      <Stepper slider={panel} label="틸트" value={item.tilt ?? 0} min={-15} max={35} onChange={(tilt) => setPose({ tilt: tilt || undefined })} />
      <Stepper slider={panel} label="스위블" value={item.swivel ?? 0} min={-90} max={90} onChange={(swivel) => setPose({ swivel: swivel || undefined })} />
      {/* 높이 조절: 받침대는 실제 높낮이 범위 정도, 모니터 암은 더 넓게 */}
      <Stepper
        slider={panel}
        label="높이"
        unit="cm"
        value={item.raise ?? 0}
        min={0}
        max={item.mount?.kind === "monitor-arm" ? 30 : 15}
        onChange={(raise) => setPose({ raise: raise || undefined })}
      />
    </>
  );
  const modelList = (panel || moreOpen) && modelOpen && item.kind === "photo" && (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingTop: 8 }}>
      {[{ kind: undefined, label: "자동" }, ...MODEL_CHOICES].map((m) => {
        const on = item.model === m.kind;
        return (
          <Pressable
            key={m.kind ?? "auto"}
            onPress={() => {
              useDeskStore.getState().setItemModel(item.id, m.kind);
              setModelOpen(false);
            }}
            accessibilityRole="button"
            accessibilityLabel={`3D 모양 ${m.label}`}
            accessibilityState={{ selected: on }}
            className={`rounded-lg border px-2.5 py-1.5 ${on ? "border-indigo-400 bg-indigo-500/20" : "border-zinc-700 active:bg-zinc-800"}`}
          >
            <Text className={`text-xs ${on ? "font-semibold text-indigo-200" : "text-zinc-300"}`}>{m.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );

  if (panel) {
    const big = (icon: React.ComponentProps<typeof Ionicons>["name"], label: string, onPress: () => void, danger?: boolean) => (
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} className="h-14 flex-1 items-center justify-center rounded-lg bg-zinc-800 active:bg-zinc-700">
        <Ionicons name={icon} size={18} color={danger ? "#f87171" : "#eceded"} />
        <Text className={`mt-1 text-xs ${danger ? "text-red-400" : "text-zinc-200"}`}>{label}</Text>
      </Pressable>
    );
    return (
      <View className="p-4" style={{ rowGap: 16 }}>
        <View>
          <Text className="text-lg font-semibold text-zinc-100">{item.name}</Text>
          <Text className="text-sm text-zinc-400" numberOfLines={1}>
            {[CATEGORY_LABEL[item.category], item.site, item.mount && `+ ${item.mount.name}`].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <View className="flex-row" style={{ gap: 6 }}>
          {big("refresh", "회전", () => updateItemRotation(item.id, item.rotation + 90))}
          {big("copy-outline", "복제", onDuplicate)}
          {big("trash-outline", "삭제", onDelete, true)}
        </View>
        {mountChips}
        <View>
          <Text className="mb-1.5 text-sm text-zinc-300">크기</Text>
          <View className="flex-row items-center">{sizeFields}</View>
        </View>
        {swatches && (
          <View className="flex-row items-center">
            <Text className="flex-1 text-sm text-zinc-300">색</Text>
            {swatches}
          </View>
        )}
        {isMonitor && <View style={{ rowGap: 12 }}>{poseControls}</View>}
        <View className="flex-row items-center" style={{ flexWrap: "wrap", rowGap: 6 }}>
          {extraChips}
        </View>
        {modelList}
      </View>
    );
  }

  return (
    <View className="mb-2 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2">
      {/* 한 줄: 이름 · 색 · 회전 · 삭제 · 더보기 */}
      <View className="flex-row items-center">
        <View className="mr-2 flex-1">
          <Text className="text-sm font-semibold text-zinc-100" numberOfLines={1}>
            {item.name}
          </Text>
          <Text className={`text-[11px] ${item.mount ? "text-indigo-300" : "text-zinc-500"}`} numberOfLines={1}>
            {item.mount ? `+ ${item.mount.name} 결합됨` : `${item.width}×${item.height}cm${item.site ? ` · ${item.site}` : ""}`}
          </Text>
        </View>
        {swatches}
        {iconBtn("refresh", "90도 회전", () => updateItemRotation(item.id, item.rotation + 90), "bg-zinc-800 active:bg-zinc-700", "#eceded")}
        {iconBtn("trash", "삭제", onDelete, "bg-zinc-800 active:bg-zinc-700", "#f87171")}
        {iconBtn(
          moreOpen ? "chevron-up" : "ellipsis-horizontal",
          moreOpen ? "접기" : "더보기",
          () => setMoreOpen((v) => !v),
          `border border-zinc-700 ${moreOpen ? "bg-zinc-800" : "active:bg-zinc-800"}`,
          "#b6b8bd",
        )}
      </View>

      {mountChips}

      {moreOpen && (
        <View className="mt-2 border-t border-zinc-800 pt-2" style={{ rowGap: 8 }}>
          <View className="flex-row items-center">
            <Text className="mr-2 text-xs text-zinc-400">크기</Text>
            {sizeFields}
          </View>
          <View className="flex-row items-center" style={{ flexWrap: "wrap", rowGap: 6 }}>
            <Chip icon="copy-outline" label="복제" onPress={onDuplicate} />
            {extraChips}
          </View>
          {isMonitor && (
            <View className="flex-row items-center" style={{ flexWrap: "wrap", rowGap: 6 }}>
              {poseControls}
            </View>
          )}
        </View>
      )}

      {modelList}
    </View>
  );
}
