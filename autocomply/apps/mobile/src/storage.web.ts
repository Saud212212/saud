import type { TokenStore } from "./client";

/**
 * Web build (preview only): tokens are kept in memory and never written to localStorage, so a
 * script on the page cannot read them after a reload. Closing the tab signs out.
 * نسخة الويب للمعاينة فقط: الرموز في الذاكرة ولا تُكتب في التخزين المحلي.
 */
const mem = new Map<string, string>();
export const tokenStore: TokenStore = {
  get: async (k) => mem.get(k) ?? null,
  set: async (k, v) => { mem.set(k, v); },
  remove: async (k) => { mem.delete(k); },
};
