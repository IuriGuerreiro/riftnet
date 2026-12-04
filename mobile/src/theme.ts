import { StyleSheet } from "react-native-unistyles";

// INVARIANT: same values as the desktop client's tokens (client/src/index.css).
const dark = {
  colors: {
    background: "#0f0a1f",
    foreground: "#f3efff",
    card: "#160f2c",
    surface: "#1c1436",
    border: "#2a1f4a",
    input: "#3a2d63",
    muted: "#a99cc9",
    brand: "#7b2fff",
    brandText: "#c9b5ff",
    destructive: "#f2555a",
    success: "#3ecf8e",
  },
  space: (n: number) => n * 4,
  radius: 10,
} as const;

declare module "react-native-unistyles" {
  export interface UnistylesThemes {
    dark: typeof dark;
  }
}

StyleSheet.configure({
  themes: { dark },
  settings: { initialTheme: "dark" },
});
