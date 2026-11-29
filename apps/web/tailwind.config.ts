import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        canvas: "var(--bg-canvas)",
        surface: "var(--bg-surface)",
        elevated: "var(--bg-elevated)",
        ink: "var(--fg-primary)",
        muted: "var(--fg-muted)",
        subtle: "var(--fg-subtle)",
        line: "var(--border-hairline)",
        "line-strong": "var(--border-strong)",
        accent: "var(--accent-primary)",
        "accent-soft": "var(--accent-soft)",
        warn: "var(--signal-warn)",
        danger: "var(--signal-danger)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
