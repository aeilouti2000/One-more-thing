const plugin = require("tailwindcss/plugin");
const { fonts } = require("./constants/theme");

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
    "./providers/**/*.{js,jsx,ts,tsx}",
    "./features/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        cove: {
          ice: "var(--color-cove-ice)",
          paper: "var(--color-cove-paper)",
          mist: "var(--color-cove-mist)",
          line: "var(--color-cove-line)",
          muted: "var(--color-cove-muted)",
          ink: "var(--color-cove-ink)",
          accent: "var(--color-cove-accent)",
          "accent-deep": "var(--color-cove-accent-deep)",
          "accent-text": "var(--color-cove-accent-text)",
          "on-accent": "var(--color-cove-on-accent)",
          soft: "var(--color-cove-soft)",
          deep: "var(--color-cove-deep)",
        },
      },
      fontFamily: {
        sans: [fonts.sans],
      },
      fontSize: {
        xs: ["12px", { lineHeight: "16px" }],
        sm: ["13px", { lineHeight: "18px" }],
        base: ["15px", { lineHeight: "21px" }],
        lg: ["17px", { lineHeight: "23px" }],
        xl: ["19px", { lineHeight: "25px" }],
        "2xl": ["22px", { lineHeight: "28px" }],
        "3xl": ["26px", { lineHeight: "32px" }],
        "4xl": ["30px", { lineHeight: "36px" }],
      },
    },
  },
  plugins: [
    // Glass theme: every card (anything on "paper") gets a thin light edge, so
    // it reads as a pane of glass. The width comes from the theme and is 0 in
    // the light and dark themes, which are therefore unchanged. A card that
    // sets its own border in `style` keeps it.
    plugin(({ addUtilities }) => {
      const edge = {
        borderWidth: "var(--cove-edge-width)",
        borderColor: "var(--color-cove-edge)",
      };
      addUtilities({
        ".bg-cove-paper": edge,
        // The same edge for a card that takes its colour from `style`.
        ".glass-edge": edge,
      });
    }),
  ],
  corePlugins: {
    preflight: false,
  },
};
