import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { Tabs, usePathname, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AuthButton } from "@/components/AuthButton";
import { WIDE } from "@/lib/layout";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const tab = (title: string, icon: IconName, focusedIcon: IconName) => ({
  title,
  tabBarIcon: ({ color, size, focused }: { color: string; size: number; focused: boolean }) => (
    <Ionicons name={focused ? focusedIcon : icon} size={size} color={color} />
  ),
});

const MENU = [
  { href: "/", label: "시뮬레이터" },
  { href: "/recommend", label: "제품 찾기" },
  { href: "/setup", label: "내 셋업" },
] as const;

/** 넓은 화면: 이름과 메뉴를 위쪽 한 줄에 (아래 탭 대신) */
function TopMenu() {
  const router = useRouter();
  const path = usePathname();
  return (
    <View className="ml-4 flex-row items-center">
      <Text className="mr-4 text-base font-semibold text-zinc-100">DeskBoard</Text>
      {MENU.map((m) => {
        const on = path === m.href;
        return (
          <Pressable key={m.href} onPress={() => router.navigate(m.href)} accessibilityRole="link" accessibilityState={{ selected: on }} className="h-11 justify-center rounded-lg px-3 active:bg-zinc-800">
            <Text className={`text-sm ${on ? "font-semibold text-indigo-300" : "text-zinc-300"}`}>{m.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  const wide = useWindowDimensions().width >= WIDE;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: "#17181b", borderBottomWidth: 1, borderBottomColor: "#2c2e33" },
        headerTintColor: "#eceded",
        headerTitleStyle: { fontSize: wide ? 14 : 17, fontWeight: wide ? "400" : "600" },
        headerShadowVisible: false,
        headerTitleAlign: "center",
        // 왼쪽 위: 로그인/회원가입 · 로그아웃 (넓은 화면은 메뉴가 오고 로그인은 오른쪽으로)
        headerLeft: () => (wide ? <TopMenu /> : <AuthButton />),
        headerRight: wide
          ? () => (
              <View className="mr-4">
                <AuthButton />
              </View>
            )
          : undefined,
        sceneStyle: { backgroundColor: "#17181b" },
        tabBarStyle: { backgroundColor: "#17181b", borderTopColor: "#2c2e33", display: wide ? "none" : "flex" },
        tabBarActiveTintColor: "#a9c0ff",
        tabBarInactiveTintColor: "#8f939b",
      }}
    >
      <Tabs.Screen
        name="index"
        // 제목은 화면이 정함 (넓은 화면: 지금 셋업 이름)
        options={{ ...tab("시뮬레이터", "grid-outline", "grid"), headerTitle: "" }}
      />
      <Tabs.Screen name="recommend" options={{ ...tab("제품 찾기", "search-outline", "search"), ...(wide && { headerTitle: "" }) }} />
      <Tabs.Screen name="setup" options={{ ...tab("내 셋업", "desktop-outline", "desktop"), ...(wide && { headerTitle: "" }) }} />
    </Tabs>
  );
}
