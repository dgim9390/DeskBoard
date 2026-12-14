import { Pressable, ScrollView, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useDeskStore } from "@/store/useDeskStore";
import { DEFAULT_KIND, ProductImage } from "./ProductImage";

/** 왼쪽 패널: 책상 위 제품 목록. 누르면 선택, 맨 위 '책상'은 책상 설정 */
export function DeskLayers({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string | null) => void }) {
  const desk = useDeskStore((s) => s.desk);
  const items = useDeskStore((s) => s.deskItems);
  const row = (on: boolean) => `h-11 flex-row items-center rounded-lg px-2 ${on ? "bg-indigo-500/20" : "active:bg-zinc-800"}`;
  const text = (on: boolean) => `ml-2.5 flex-1 text-sm ${on ? "font-semibold text-zinc-50" : "text-zinc-200"}`;

  return (
    <View className="flex-1 px-2.5 pt-3">
      <Text className="px-2 pb-2 text-sm font-semibold text-zinc-100">책상 위 {items.length}개</Text>
      <ScrollView contentContainerStyle={{ paddingBottom: 8 }}>
        <Pressable onPress={() => onSelect(null)} accessibilityRole="button" accessibilityLabel="책상 설정" accessibilityState={{ selected: !selectedId }} className={row(!selectedId)}>
          <View className="h-7 w-10 items-center justify-center rounded bg-zinc-800">
            <Ionicons name="options-outline" size={16} color="#d6d7da" />
          </View>
          <Text className={text(!selectedId)} numberOfLines={1}>
            책상 {desk.width}×{desk.depth}cm
          </Text>
        </Pressable>
        {items.map((i) => {
          const on = i.id === selectedId;
          return (
            <Pressable key={i.id} onPress={() => onSelect(i.id)} accessibilityRole="button" accessibilityLabel={`${i.name} 선택`} accessibilityState={{ selected: on }} className={row(on)}>
              <View className="h-7 w-10 items-center justify-center rounded bg-[#c9ccd3]">
                <ProductImage kind={i.kind ?? DEFAULT_KIND[i.category]} imageUrl={i.imageUrl} label={i.name} color={i.color} mount={i.mount} width={32} height={22} dims={{ w: i.width, h: i.height }} />
              </View>
              <Text className={text(on)} numberOfLines={1}>
                {i.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
