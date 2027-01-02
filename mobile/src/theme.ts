import { StyleSheet } from "react-native-unistyles";

// INVARIANT: same values as the desktop client's tokens (client/src/index.css).
const dark = {
  colors: {
    ink: "#0a0717",
    background: "#0f0a1f",
    surface1: "#160f2c",
    surface2: "#1c1436",
    surface3: "#251b45",
    surface4: "#30245a",
    line: "#2a1f4a",
    lineStrong: "#3a2d63",
    text: "#f3efff",
    muted: "#a99cc9",
    subtle: "#9a8dbf",
    brand: "#7b2fff",
    brandText: "#c9b5ff",
    onBrand: "#ffffff",
    pink: "#ff6bd6",
    success: "#3ecf8e",
    warning: "#f0b232",
    danger: "#f2555a",
    dangerFill: "#cf3440",
  },
  // INVARIANT: these names match the font files embedded by the expo-font plugin in app.json.
  fonts: {
    regular: "Figtree_400Regular",
    medium: "Figtree_500Medium",
    semibold: "Figtree_600SemiBold",
    display: "Rubik_600SemiBold",
    displayMedium: "Rubik_500Medium",
  },
  space: (n: number) => n * 4,
} as const;

declare module "react-native-unistyles" {
  export interface UnistylesThemes {
    dark: typeof dark;
  }
}

export const colors = dark.colors;

StyleSheet.configure({
  themes: { dark },
  settings: { initialTheme: "dark" },
});
