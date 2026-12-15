import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "../../packages/ui/src/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        "cba-green": "#1B7A3C",
        "cba-green-dark": "#145230",
        "cba-green-light": "#2a9e52",
        "cba-teal": "#4DB8A0",
        "cba-lime": "#8DC63F",
        "cba-dark": "#0f2d1a",
        "cba-gray": "#F4F7F5",
      },
      fontFamily: {
        sans: ["var(--font-jost)", "system-ui", "sans-serif"],
        display: ["var(--font-poppins)", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
