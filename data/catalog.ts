import type { Category, NewDeskItem } from "@/store/useDeskStore";

export const CATEGORY_LABEL: Record<Category, string> = {
  monitor: "모니터",
  keyboard: "키보드",
  mouse: "마우스",
  laptop: "노트북",
  accessory: "액세서리",
};

export const CATEGORY_COLOR: Record<Category, string> = {
  monitor: "#3b82f6",
  keyboard: "#a855f7",
  mouse: "#10b981",
  laptop: "#f59e0b",
  accessory: "#ec4899",
};

/** 장비 추가 칸의 카테고리 블록 */
export type PickerGroup = "monitor" | "computer" | "keyboard" | "mouse" | "game" | "audio" | "stand" | "charge" | "light" | "decor";

export const PICKER_GROUPS: { key: PickerGroup; label: string }[] = [
  { key: "monitor", label: "모니터" },
  { key: "computer", label: "컴퓨터" },
  { key: "keyboard", label: "키보드" },
  { key: "mouse", label: "마우스·매트" },
  { key: "game", label: "게임" },
  { key: "audio", label: "오디오" },
  { key: "stand", label: "거치대" },
  { key: "charge", label: "충전·허브" },
  { key: "light", label: "조명" },
  { key: "decor", label: "소품" },
];

type CatalogEntry = Omit<NewDeskItem, "x" | "y"> & { key: string; group: PickerGroup };

// 크기는 실제 책상 위 점유 면적(cm, 위에서 내려다본 기준). x, y는 추가 시 책상 중앙으로 덮어씌워짐
// 같은 kind 중 처음 나오는 항목이 링크로 추가할 때의 기본 크기로 쓰이므로 대표 크기를 먼저 둠
// 데스크 셋업 커뮤니티(r/desksetup 등)에서 자주 보이는 제품군 위주. 크기는 대표 모델 기준 대략값
export const CATALOG: CatalogEntry[] = [
  // ── 모니터: 가로는 베젤 포함 폭, 세로는 위에서 본 깊이(스탠드 받침 포함)
  { group: "monitor", key: "mon24", kind: "monitor", name: '24" 모니터', category: "monitor", width: 54.5, height: 20, price: 199000 },
  { group: "monitor", key: "mon27", kind: "monitor", name: '27" 모니터', category: "monitor", width: 61.5, height: 22, price: 329000 },
  { group: "monitor", key: "mon32", kind: "monitor", name: '32" 모니터', category: "monitor", width: 72.5, height: 25, price: 459000 },
  { group: "monitor", key: "mon34", kind: "ultrawide", name: '34" 울트라와이드', category: "monitor", width: 81.5, height: 24, price: 649000 },
  { group: "monitor", key: "mon45", kind: "ultrawide", name: '45" OLED 울트라와이드', category: "monitor", width: 99, height: 30, price: 1590000 },
  { group: "monitor", key: "mon49", kind: "ultrawide", name: '49" 슈퍼 울트라와이드', category: "monitor", width: 115, height: 35, price: 1490000 },
  { group: "monitor", key: "studio-display", kind: "monitor", name: "스튜디오 디스플레이 27\"", category: "monitor", width: 62.3, height: 16.8, price: 2090000, color: "white" },
  { group: "monitor", key: "portable-mon", kind: "monitor", name: '포터블 모니터 15.6"', category: "monitor", width: 36, height: 10, price: 189000 },
  { group: "monitor", key: "webcam", kind: "webcam", name: "웹캠", category: "accessory", width: 10, height: 3.5, price: 99000 },

  // ── 컴퓨터: 맥북 펼침/덮음 × 13·14·15·16인치 (애플 공개 규격, 두께 제외)
  { group: "computer", key: "mb13-open", kind: "macbook-open", name: '맥북 13" 펼침', category: "laptop", width: 30.41, height: 21.5, price: 1590000 },
  { group: "computer", key: "mb13-closed", kind: "macbook-closed", name: '맥북 13" 덮음', category: "laptop", width: 30.41, height: 21.5, price: 1590000 },
  { group: "computer", key: "mb14-open", kind: "macbook-open", name: '맥북 14" 펼침', category: "laptop", width: 31.26, height: 22.12, price: 2390000 },
  { group: "computer", key: "mb14-closed", kind: "macbook-closed", name: '맥북 14" 덮음', category: "laptop", width: 31.26, height: 22.12, price: 2390000 },
  { group: "computer", key: "mb15-open", kind: "macbook-open", name: '맥북 15" 펼침', category: "laptop", width: 34.04, height: 23.76, price: 1890000 },
  { group: "computer", key: "mb15-closed", kind: "macbook-closed", name: '맥북 15" 덮음', category: "laptop", width: 34.04, height: 23.76, price: 1890000 },
  { group: "computer", key: "mb16-open", kind: "macbook-open", name: '맥북 16" 펼침', category: "laptop", width: 35.57, height: 24.81, price: 3490000 },
  { group: "computer", key: "mb16-closed", kind: "macbook-closed", name: '맥북 16" 덮음', category: "laptop", width: 35.57, height: 24.81, price: 3490000 },
  { group: "computer", key: "notebook", kind: "laptop", name: "노트북 15.6", category: "laptop", width: 36, height: 25, price: 1290000 },
  { group: "computer", key: "pc-tower", kind: "pc-tower", name: "PC 본체", category: "accessory", width: 21, height: 45, price: 1500000 },
  { group: "computer", key: "mini-pc", kind: "mini-pc", name: "미니 PC (맥 미니)", category: "accessory", width: 13, height: 13, price: 890000 },
  { group: "computer", key: "mac-studio", kind: "mini-pc", name: "맥 스튜디오", category: "accessory", width: 19.7, height: 19.7, tall: 9.5, price: 3290000 },
  { group: "computer", key: "tablet-stand", kind: "tablet-stand", name: "태블릿 + 거치대", category: "accessory", width: 18, height: 14, price: 29000 },

  // ── 키보드
  { group: "keyboard", key: "kb-tkl", kind: "keyboard", name: "텐키리스 키보드", category: "keyboard", width: 36, height: 14, price: 129000 },
  { group: "keyboard", key: "kb-full", kind: "keyboard-full", name: "풀사이즈 키보드", category: "keyboard", width: 44, height: 14, price: 99000 },
  { group: "keyboard", key: "kb-75", kind: "keyboard", name: "75% 키보드", category: "keyboard", width: 32.5, height: 13.5, price: 139000 },
  { group: "keyboard", key: "kb-65", kind: "keyboard", name: "65% 키보드", category: "keyboard", width: 31, height: 11, price: 119000 },
  { group: "keyboard", key: "kb-magic", kind: "keyboard", name: "매직 키보드", category: "keyboard", width: 27.9, height: 11.5, price: 149000, color: "white" },
  { group: "keyboard", key: "kb-magic-full", kind: "keyboard-full", name: "매직 키보드 (숫자 키패드)", category: "keyboard", width: 41.9, height: 11.5, price: 199000, color: "white" },
  { group: "keyboard", key: "numpad", kind: "numpad", name: "숫자 키패드", category: "keyboard", width: 9, height: 13, price: 39000 },
  { group: "keyboard", key: "macro-pad", kind: "macro-pad", name: "매크로 컨트롤러", category: "accessory", width: 12, height: 8, price: 149000 },
  { group: "keyboard", key: "stream-deck", kind: "macro-pad", name: "스트림 덱 (15키)", category: "accessory", width: 11.8, height: 8.4, price: 229000 },
  { group: "keyboard", key: "wrist-rest", kind: "wrist-rest", name: "손목 받침대", category: "accessory", width: 44, height: 9, price: 19000 },
  { group: "keyboard", key: "drawing-tablet", kind: "drawing-tablet", name: "드로잉 태블릿", category: "accessory", width: 35, height: 22, price: 290000 },

  // ── 마우스·매트
  { group: "mouse", key: "mouse", kind: "mouse", name: "무선 마우스", category: "mouse", width: 6.5, height: 11.5, price: 59000 },
  { group: "mouse", key: "mouse-vert", kind: "mouse-vertical", name: "버티컬 마우스", category: "mouse", width: 8, height: 12, price: 79000 },
  { group: "mouse", key: "mouse-gaming", kind: "mouse", name: "게이밍 마우스", category: "mouse", width: 6.3, height: 12.5, price: 159000 },
  { group: "mouse", key: "mouse-ergo", kind: "mouse", name: "MX 마스터형 마우스", category: "mouse", width: 8.4, height: 12.5, price: 139000 },
  { group: "mouse", key: "mouse-magic", kind: "mouse", name: "매직 마우스", category: "mouse", width: 5.7, height: 11.4, price: 109000, color: "white" },
  { group: "mouse", key: "trackpad", kind: "trackpad", name: "매직 트랙패드", category: "accessory", width: 16, height: 11.5, price: 189000 },
  { group: "mouse", key: "mouse-pad", kind: "mouse-pad", name: "마우스 패드", category: "accessory", width: 30, height: 25, price: 12000 },
  { group: "mouse", key: "desk-mat", kind: "desk-mat", name: "데스크 매트", category: "accessory", width: 80, height: 40, price: 29000 },
  { group: "mouse", key: "desk-mat-xl", kind: "desk-mat", name: "데스크 매트 (대형)", category: "accessory", width: 90, height: 40, price: 35000 },
  { group: "mouse", key: "desk-mat-xxl", kind: "desk-mat", name: "데스크 매트 (특대)", category: "accessory", width: 120, height: 60, price: 49000 },

  // ── 게임: 휴대용 게임기는 화면 쪽이 위로 오게 눕힌 크기
  { group: "game", key: "steam-deck", kind: "handheld", name: "스팀덱", category: "accessory", width: 29.8, height: 11.7, price: 589000 },
  { group: "game", key: "switch-oled", kind: "handheld", name: "닌텐도 스위치 OLED", category: "accessory", width: 24.2, height: 10.2, price: 415000, color: "white" },
  { group: "game", key: "switch-2", kind: "handheld", name: "닌텐도 스위치 2", category: "accessory", width: 27.2, height: 11.6, price: 648000 },
  { group: "game", key: "rog-ally", kind: "handheld", name: "ROG 앨리", category: "accessory", width: 28, height: 11.1, price: 899000, color: "white" },
  { group: "game", key: "ps-portal", kind: "handheld", name: "PS 포탈", category: "accessory", width: 30.5, height: 11.5, price: 299000, color: "white" },
  { group: "game", key: "gamepad", kind: "gamepad", name: "게임패드", category: "accessory", width: 15.5, height: 10.5, price: 69000 },
  { group: "game", key: "dualsense", kind: "gamepad", name: "듀얼센스 (PS5 패드)", category: "accessory", width: 16, height: 10.6, price: 89000, color: "white" },
  { group: "game", key: "xbox-pad", kind: "gamepad", name: "Xbox 컨트롤러", category: "accessory", width: 15.3, height: 10.6, price: 69000 },
  { group: "game", key: "ps5", kind: "console", name: "PS5 (세워 둠)", category: "accessory", width: 9.6, height: 26.3, tall: 35.8, price: 688000, color: "white" },
  { group: "game", key: "xbox-x", kind: "console", name: "Xbox 시리즈 X", category: "accessory", width: 15.1, height: 15.1, tall: 30.1, price: 688000 },

  // ── 오디오
  { group: "audio", key: "speaker", kind: "speaker", name: "북쉘프 스피커", category: "accessory", width: 15, height: 18, price: 189000 },
  { group: "audio", key: "studio-monitor", kind: "speaker", name: "스튜디오 모니터 스피커", category: "accessory", width: 18, height: 24, price: 390000 },
  { group: "audio", key: "speaker-stand", kind: "speaker-stand", name: "스피커 받침대", category: "accessory", width: 15, height: 18, price: 39000 },
  { group: "audio", key: "soundbar", kind: "soundbar", name: "PC 사운드바", category: "accessory", width: 45, height: 8, price: 89000 },
  { group: "audio", key: "headphones", kind: "headphones", name: "헤드폰", category: "accessory", width: 17, height: 19, price: 399000 },
  { group: "audio", key: "headphone-stand", kind: "headphone-stand", name: "헤드폰 거치대", category: "accessory", width: 13, height: 13, price: 25000 },
  { group: "audio", key: "earbuds", kind: "earbuds", name: "무선 이어폰", category: "accessory", width: 6, height: 5, price: 249000 },
  { group: "audio", key: "mic-arm", kind: "mic-arm", name: "마이크 + 붐암", category: "accessory", width: 14, height: 45, price: 159000 },
  { group: "audio", key: "audio-interface", kind: "audio-interface", name: "오디오 인터페이스", category: "accessory", width: 18, height: 12, price: 199000 },
  { group: "audio", key: "dac-amp", kind: "audio-interface", name: "DAC · 헤드폰 앰프", category: "accessory", width: 10, height: 14, price: 159000 },

  // ── 거치대
  { group: "stand", key: "arm", kind: "monitor-arm", name: "모니터 암", category: "accessory", width: 11, height: 21, price: 69000 },
  { group: "stand", key: "monitor-riser", kind: "monitor-riser", name: "모니터 받침대", category: "accessory", width: 60, height: 22, price: 39000 },
  { group: "stand", key: "lstand", kind: "laptop-stand", name: "노트북 받침대", category: "accessory", width: 26, height: 23, price: 39000 },
  { group: "stand", key: "vstand", kind: "laptop-vertical-stand", name: "노트북 수직 거치대", category: "accessory", width: 5, height: 18, price: 29000 },
  { group: "stand", key: "desk-shelf", kind: "desk-shelf", name: "데스크 선반 (2단)", category: "accessory", width: 80, height: 22, price: 59000 },
  { group: "stand", key: "phone-stand", kind: "phone-stand", name: "스마트폰 거치대", category: "accessory", width: 8, height: 10, price: 15000 },

  // ── 충전·허브
  { group: "charge", key: "wireless-charger", kind: "wireless-charger", name: "무선 충전 패드", category: "accessory", width: 10, height: 10, price: 25000 },
  { group: "charge", key: "magsafe-3in1", kind: "phone-stand", name: "3-in-1 맥세이프 충전 스탠드", category: "accessory", width: 17, height: 10, price: 129000, color: "white" },
  { group: "charge", key: "usbc-hub", kind: "usbc-hub", name: "USB-C 허브", category: "accessory", width: 15, height: 4, price: 49000 },
  { group: "charge", key: "dock", kind: "usbc-hub", name: "썬더볼트 독", category: "accessory", width: 19, height: 8, price: 349000 },
  { group: "charge", key: "power-strip", kind: "power-strip", name: "슬림 멀티탭", category: "accessory", width: 34, height: 6, price: 19000 },

  // ── 조명
  { group: "light", key: "lamp", kind: "lamp", name: "데스크 램프", category: "accessory", width: 20, height: 20, price: 45000 },
  { group: "light", key: "light-bar", kind: "light-bar", name: "모니터 라이트바", category: "accessory", width: 45, height: 12, price: 59000 },
  { group: "light", key: "key-light", kind: "key-light", name: "키라이트 (방송 조명)", category: "accessory", width: 20, height: 20, price: 159000 },
  { group: "light", key: "mood-light", kind: "mood-light", name: "무드등", category: "accessory", width: 10, height: 10, price: 29000 },
  { group: "light", key: "candle", kind: "candle", name: "캔들", category: "accessory", width: 8, height: 8, price: 25000 },

  // ── 소품
  { group: "decor", key: "plant", kind: "plant", name: "탁상 화분", category: "accessory", width: 13, height: 13, price: 18000 },
  { group: "decor", key: "plant-small", kind: "plant", name: "미니 선인장", category: "accessory", width: 8, height: 8, price: 9000 },
  { group: "decor", key: "mug", kind: "mug", name: "머그컵", category: "accessory", width: 12, height: 9, price: 15000 },
  { group: "decor", key: "tumbler", kind: "tumbler", name: "텀블러", category: "accessory", width: 8, height: 8, price: 35000 },
  { group: "decor", key: "clock", kind: "clock", name: "디지털 탁상시계", category: "accessory", width: 14, height: 5, price: 29000 },
  { group: "decor", key: "humidifier", kind: "humidifier", name: "미니 가습기", category: "accessory", width: 10, height: 10, price: 32000 },
  { group: "decor", key: "desk-fan", kind: "desk-fan", name: "탁상 선풍기", category: "accessory", width: 18, height: 15, price: 39000 },
  { group: "decor", key: "notebook-pad", kind: "notebook-pad", name: "노트 & 펜", category: "accessory", width: 30, height: 21, price: 12000 },
  { group: "decor", key: "pen-cup", kind: "pen-cup", name: "펜꽂이", category: "accessory", width: 8, height: 8, price: 12000 },
  { group: "decor", key: "books", kind: "books", name: "책 + 북엔드", category: "accessory", width: 24, height: 18, price: 30000 },
  { group: "decor", key: "photo-frame", kind: "photo-frame", name: "액자", category: "accessory", width: 15, height: 6, price: 15000 },
  { group: "decor", key: "calendar", kind: "calendar", name: "탁상 달력", category: "accessory", width: 18, height: 8, price: 9000 },
  { group: "decor", key: "desk-organizer", kind: "desk-organizer", name: "데스크 정리함", category: "accessory", width: 24, height: 12, price: 22000 },
];
