import { ToastAndroid } from "react-native";

export function soon(what: string) {
  ToastAndroid.show(`${what}: not built yet`, ToastAndroid.SHORT);
}
