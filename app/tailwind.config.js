/** @type {import('tailwindcss').Config} */
module.exports = {
  // 터치 화면(휴대폰)에서는 hover: 효과를 쓰지 않는다 — 탭한 자리가 다음 화면에서
  // "마우스 올림"으로 남아 카드에 테두리가 생기는 현상 방지 (2026-11-24)
  future: { hoverOnlyWhenSupported: true },
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // SELLER:DA(이즈뷰) 컨셉: 이즈뷰 블루 + 연분홍 보조 + 잉크
        volt: {
          DEFAULT: "#0050C8",
          50: "#EFF5FF",
        },
        obsidian: {
          DEFAULT: "#050505",
        },
        crystal: {
          DEFAULT: "#F5F5F5",
        },
        brand: {
          50: "#eff5ff",
          100: "#e0ebff",
          200: "#c7dbff",
          300: "#9dc0fb",
          400: "#5e95ea",
          500: "#1f66d6",
          600: "#0050c8",
          700: "#0042a6",
          800: "#063886",
          900: "#0b2f6b",
          950: "#081d44",
        },
      },
      fontFamily: {
        // SELLER:DA: 이즈뷰 공개 사이트와 같은 깔끔한 고딕 계열
        sans: [
          "Pretendard",
          "Noto Sans KR",
          "Apple SD Gothic Neo",
          "Malgun Gothic",
          "-apple-system",
          "BlinkMacSystemFont",
          "system-ui",
          "sans-serif",
        ],
        display: [
          "Pretendard",
          "Noto Sans KR",
          "Apple SD Gothic Neo",
          "Malgun Gothic",
          "system-ui",
          "sans-serif",
        ],
      },
      borderRadius: {
        // 전반적으로 살짝 더 둥글게(친근한 톤)
        "4xl": "2rem",
      },
      keyframes: {
        "slide-up": {
          "0%": { transform: "translateY(10px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
        "fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "count-down": {
          "0%": { transform: "scale(1)" },
          "50%": { transform: "scale(1.1)" },
          "100%": { transform: "scale(1)" },
        },
      },
      animation: {
        "slide-up": "slide-up 0.5s ease-out",
        "fade-in": "fade-in 0.6s ease-out",
        "count-down": "count-down 1s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
