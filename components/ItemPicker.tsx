import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CATALOG, CATEGORY_LABEL, PICKER_GROUPS, type PickerGroup } from "@/data/catalog";
import { useDeskStore, type CustomProduct } from "@/store/useDeskStore";
import { ProductImage } from "./ProductImage";

type Entry = (typeof CATALOG)[number];
type Filter = "all" | "mine" | PickerGroup;

interface Props {
  onPick: (entry: Entry) => void;
  onPickCustom: (p: CustomProduct) => void;
  /** 링크로 제품 추가 창 열기 */
  onAddLink: () => void;
  /** 3D 모델 파일(.glb)로 제품 추가 */
  onAddModel: () => void;
  /** "내 제품"에서 삭제 (확인은 부모가) */
  onRemoveCustom: (p: CustomProduct) => void;
  /** 넓은 화면: 분류와 링크·3D 파일 버튼을 한 줄에 */
  dock?: boolean;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

export function ItemPicker({ onPick, onPickCustom, onAddLink, onAddModel, onRemoveCustom, dock = false, collapsed = false, onToggleCollapsed }: Props) {
  const customProducts = useDeskStore((s) => s.customProducts);
  const [picked, setFilter] = useState<Filter>("all");
  const filter = picked === "mine" && !customProducts.length ? "all" : picked; // 내 제품을 다 지우면 전체로
  const visible = filter === "all" ? CATALOG : filter === "mine" ? [] : CATALOG.filter((e) => e.group === filter);
  const showCustom = filter === "all" || filter === "mine";
  const chips: { key: Filter; label: string }[] = [
    { key: "all", label: "전체" },
    ...(customProducts.length ? [{ key: "mine" as Filter, label: `내 제품 ${customProducts.length}` }] : []),
    ...PICKER_GROUPS,
  ];

  const card = "w-28 rounded-xl bg-zinc-900 p-1.5 active:bg-zinc-800";

  // 마우스 휠(세로)로도 가로 목록을 넘길 수 있게
  const listRef = useRef<ScrollView>(null);
  useEffect(() => {
    const el = Platform.OS === "web" ? (listRef.current?.getScrollableNode() as HTMLElement | undefined) : undefined;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [filter, collapsed]);

  const tools = (
    <>
      {!collapsed && (
        <>
          {/* 목록에 없는 제품: 링크·사진으로, 또는 3D 모델 파일로 */}
          <Pressable
            onPress={onAddLink}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="링크로 제품 추가"
            className="mr-1 flex-row items-center rounded-lg border border-indigo-400/50 px-2 py-1 active:bg-indigo-500/15"
          >
            <Ionicons name="link" size={13} color="#a9c0ff" />
            <Text className="ml-1 text-xs font-semibold text-indigo-200">링크</Text>
          </Pressable>
          <Pressable
            onPress={onAddModel}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="3D 모델 파일로 제품 추가"
            className="mr-1 flex-row items-center rounded-lg border border-indigo-400/50 px-2 py-1 active:bg-indigo-500/15"
          >
            <Ionicons name="cube-outline" size={13} color="#a9c0ff" />
            <Text className="ml-1 text-xs font-semibold text-indigo-200">3D 파일</Text>
          </Pressable>
        </>
      )}
      {onToggleCollapsed && (
        <Pressable
          onPress={onToggleCollapsed}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={collapsed ? "장비 추가 펼치기" : "장비 추가 접기"}
          className="flex-row items-center rounded-lg px-2 py-1 active:bg-zinc-800"
        >
          <Ionicons name={collapsed ? "chevron-up" : "chevron-down"} size={14} color="#a3a6ad" />
        </Pressable>
      )}
    </>
  );
  const header = (
    <View className="mb-2 flex-row items-center px-1">
      <Text className="flex-1 text-sm font-semibold text-zinc-400">장비 추가</Text>
      {tools}
    </View>
  );

  // 접으면 제목 줄만
  if (collapsed) return header;

  const chipList = chips.map((c) => {
    const on = c.key === filter;
    return (
      <Pressable
        key={c.key}
        onPress={() => setFilter(c.key)}
        accessibilityRole="button"
        accessibilityLabel={`${c.label} 카테고리`}
        accessibilityState={{ selected: on }}
        className={`rounded-lg border px-3 py-1.5 ${on ? "border-indigo-400 bg-indigo-500/20" : "border-transparent active:bg-zinc-800"}`}
      >
        <Text className={`text-xs ${on ? "font-semibold text-indigo-200" : "text-zinc-300"}`}>{c.label}</Text>
      </Pressable>
    );
  });

  const cards = (
    <>
      {showCustom && (
        <>
          {customProducts.map((p) => (
            <Pressable key={p.id} onPress={() => onPickCustom(p)} accessibilityLabel={`${p.name} 추가`} className={card}>
              <View className="h-16 w-full items-center justify-center rounded-md bg-[#c9ccd3]">
                <ProductImage kind={p.kind} imageUrl={p.imageUrl} label={p.name} color={p.color} width={88} height={52} dims={{ w: p.width, h: p.height }} />
              </View>
              <Text className="ml-1 mt-1.5 text-xs font-semibold text-zinc-100" numberOfLines={1}>
                {p.name}
              </Text>
              <Text className="ml-1 text-[10px] text-zinc-500" numberOfLines={1}>
                {p.width}×{p.height}cm{p.site ? ` · ${p.site}` : ""}
              </Text>
              <Pressable
                onPress={() => onRemoveCustom(p)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${p.name} 내 제품에서 삭제`}
                className="absolute right-1 top-1 h-5 w-5 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900"
              >
                <Ionicons name="close" size={12} color="#d6d7da" />
              </Pressable>
            </Pressable>
          ))}
        </>
      )}

      {visible.map((entry) => (
        <Pressable key={entry.key} onPress={() => onPick(entry)} className={card}>
          <View className="h-16 w-full items-center justify-center rounded-md bg-[#c9ccd3]">
            <ProductImage kind={entry.kind!} width={88} height={52} color={entry.color} dims={{ w: entry.width, h: entry.height }} />
          </View>
          <Text className="ml-1 mt-1.5 text-xs font-semibold text-zinc-100" numberOfLines={1}>
            {entry.name}
          </Text>
          <Text
            className="ml-1 text-[10px] text-zinc-500"
            numberOfLines={1}
            accessibilityLabel={`${CATEGORY_LABEL[entry.category]} ${entry.width}×${entry.height}cm`}
          >
            {entry.width}×{entry.height}cm
          </Text>
        </Pressable>
      ))}
    </>
  );

  const chipRow = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={dock ? { flex: 1 } : undefined} contentContainerStyle={{ gap: 4, paddingHorizontal: 4, paddingBottom: dock ? 0 : 8 }}>
      {chipList}
    </ScrollView>
  );

  return (
    <View>
      {dock ? (
        <View className="mb-2 flex-row items-center" style={{ gap: 8 }}>
          {chipRow}
          <View className="flex-row items-center">{tools}</View>
        </View>
      ) : (
        <>
          {header}
          {chipRow}
        </>
      )}

      <ScrollView
        key={filter} // 카테고리를 바꾸면 스크롤을 처음으로
        ref={listRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingHorizontal: 4 }}
      >
        {cards}
      </ScrollView>
    </View>
  );
}
