// INVARIANT: Expo inlines EXPO_PUBLIC_* at build time; keep the full `process.env.X` expression.
const envHttpUrl: unknown = process.env.EXPO_PUBLIC_API_HTTP;

// INVARIANT: 10.0.2.2 is the host machine as seen from the Android emulator.
export const platform = {
  kind: "mobile",
  httpUrl: typeof envHttpUrl === "string" ? envHttpUrl : "http://10.0.2.2:7100",
  deviceName: "Android app",
} as const;
