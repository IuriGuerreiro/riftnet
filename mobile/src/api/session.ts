import { type AuthState, createAuthStore } from "@riftnet/client-shared/auth-store";
import { createHttp } from "@riftnet/client-shared/http";
import * as SecureStore from "expo-secure-store";
import { useStore } from "zustand";
import type { StateStorage } from "zustand/middleware";

import { API_HTTP } from "../config";

export const secureStorage: StateStorage = {
  getItem: (key) => SecureStore.getItem(key),
  setItem: (key, value) => {
    SecureStore.setItem(key, value);
  },
  removeItem: (key) => SecureStore.deleteItemAsync(key),
};

const store = createAuthStore(() => secureStorage);

export const useAuth = Object.assign(
  <T>(selector: (state: AuthState) => T): T => useStore(store, selector),
  store,
);

export const { http, freshAccessToken } = createHttp({ baseUrl: API_HTTP, auth: useAuth });
