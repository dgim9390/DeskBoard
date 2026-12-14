/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,jsx,ts,tsx}", "./components/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      borderRadius: { DEFAULT: "4px", md: "4px", lg: "6px", xl: "8px", "2xl": "10px" },
      // 어두운 작업실 화면. zinc 숫자가 클수록 '배경 쪽'(950 = 바탕, 900 = 카드, 800·700 = 선), 작을수록 '글자 쪽'(100 = 제목)
      colors: {
        zinc: {
          50: "#ffffff",
          100: "#eceded",
          200: "#d6d7da",
          300: "#b6b8bd",
          400: "#a3a6ad",
          500: "#8f939b",
          600: "#7d8089",
          700: "#3d4047",
          800: "#2c2e33",
          900: "#212327",
          950: "#17181b",
        },
        // 강조색: 밤 조명 같은 옅은 파랑. 이 위의 글자는 onaccent(짙은 색)
        indigo: {
          100: "#e1e9ff",
          200: "#c3d3ff",
          300: "#a9c0ff",
          400: "#a9c0ff",
          500: "#a9c0ff",
          600: "#8fabf5",
        },
        onaccent: "#10131c",
      },
    },
  },
  plugins: [],
};
