import { Platform } from "react-native";

const apiHttp = process.env.EXPO_PUBLIC_API_HTTP as string | undefined;

export const API_HTTP: string = apiHttp ?? "https://api.riftnet.app";

function deviceName(): string {
  if (Platform.OS !== "android") return "Phone";
  const { Brand, Model } = Platform.constants;
  return `${Brand.charAt(0).toUpperCase()}${Brand.slice(1)} ${Model}`.slice(0, 64);
}

export const DEVICE = { name: deviceName(), platform: "mobile" } as const;
