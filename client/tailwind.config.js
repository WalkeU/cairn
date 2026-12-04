/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)"],
        display: ["var(--font-display)"],
      },
      borderRadius: {
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
        "2xl": "var(--radius-2xl)",
      },
      colors: {
        ink: {
          950: "rgb(var(--ink-950) / <alpha-value>)",
          900: "rgb(var(--ink-900) / <alpha-value>)",
          700: "rgb(var(--ink-700) / <alpha-value>)",
          500: "rgb(var(--ink-500) / <alpha-value>)",
          300: "rgb(var(--ink-300) / <alpha-value>)",
          100: "rgb(var(--ink-100) / <alpha-value>)",
          50: "rgb(var(--ink-50) / <alpha-value>)",
        },
        brand: {
          600: "rgb(var(--brand-600) / <alpha-value>)",
          500: "rgb(var(--brand-500) / <alpha-value>)",
          400: "rgb(var(--brand-400) / <alpha-value>)",
          100: "rgb(var(--brand-100) / <alpha-value>)",
        },
        subtask: {
          600: "rgb(var(--subtask-600) / <alpha-value>)",
          500: "rgb(var(--subtask-500) / <alpha-value>)",
          100: "rgb(var(--subtask-100) / <alpha-value>)",
        },
        danger: {
          DEFAULT: "rgb(var(--danger) / <alpha-value>)",
          text: "rgb(var(--danger-text) / <alpha-value>)",
        },
        warning: "rgb(var(--warning) / <alpha-value>)",
        primary: {
          DEFAULT: "rgb(var(--primary) / <alpha-value>)",
          hover: "rgb(var(--primary-hover) / <alpha-value>)",
          on: "rgb(var(--on-primary) / <alpha-value>)",
        },
        header: "rgb(var(--header-bg) / <alpha-value>)",
        urgent: "rgb(var(--urgent) / <alpha-value>)",
        surface: "rgb(var(--surface) / <alpha-value>)",
        night: "rgb(var(--night) / <alpha-value>)",
      },
      boxShadow: {
        card: "0 1px 2px rgb(var(--shadow) / 0.06), 0 1px 1px rgb(var(--shadow) / 0.04)",
        "card-hover": "0 4px 14px rgb(var(--shadow) / 0.10)",
        panel: "-8px 0 30px rgb(var(--shadow) / 0.10)",
      },
    },
  },
  plugins: [],
};
