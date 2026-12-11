/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,jsx,ts,tsx}", "./components/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      // 카드·버튼·입력칸 모서리를 각지게 (rounded-full 동그라미는 그대로)
      borderRadius: { DEFAULT: "2px", md: "2px", lg: "3px", xl: "3px", "2xl": "4px" },
      // 밝은 화면(쇼룸·카탈로그 느낌). 클래스 이름은 어두운 화면 시절 그대로 두고 색만 바꿈:
      // zinc 숫자가 클수록 '배경 쪽'(950 = 바탕, 900 = 카드, 800·700 = 선), 작을수록 '글자 쪽'(100 = 제목)
      colors: {
        zinc: {
          50: "#111316",
          100: "#1d2024",
          200: "#33373d",
          300: "#4b5058",
          400: "#6b7280",
          500: "#8a9099",
          600: "#b4b9bf",
          700: "#dde0e4",
          800: "#eceef1",
          900: "#ffffff",
          950: "#f5f6f8",
        },
        // 강조색: 보라 대신 하늘빛 파랑 (200·300 은 밝은 바탕 위 글자용으로 진하게)
        indigo: {
          100: "#e6f4fd",
          200: "#0b6fa8",
          300: "#0c7fc2",
          400: "#2b9fe6",
          500: "#1592d8",
          600: "#0c7fc2",
        },
        // 어두운 바탕용으로 쓰던 옅은 상태색을 밝은 바탕에서 읽히게
        emerald: { 300: "#059669", 400: "#059669" },
        amber: { 400: "#b45309" },
        red: { 300: "#dc2626", 400: "#dc2626" },
      },
    },
  },
  plugins: [],
};
