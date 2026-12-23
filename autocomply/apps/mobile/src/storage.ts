import * as SecureStore from "expo-secure-store";
import type { TokenStore } from "./client";

/** Tokens in the device keychain (iOS Keychain / Android Keystore). / الرموز في سلسلة مفاتيح الجهاز. */
export const tokenStore: TokenStore = {
  get: (k) => SecureStore.getItemAsync(k),
  set: (k, v) => SecureStore.setItemAsync(k, v),
  remove: (k) => SecureStore.deleteItemAsync(k),
};
