import { describe, expect, it, vi } from "vitest";
import { ApiError, AutoComplyClient, sar, SessionExpiredError, type TokenStore } from "../src/client";

const memoryStore = (): TokenStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); }, remove: async (k) => { data.delete(k); } };
};
const res = (status: number, body: unknown) => ({ status, json: async () => body });

describe("mobile API client", () => {
  it("logs in, stores tokens and sends the bearer token", async () => {
    const store = memoryStore();
    const f = vi.fn()
      .mockResolvedValueOnce(res(200, { accessToken: "a1", refreshToken: "r1" }))
      .mockResolvedValueOnce(res(200, { ok: true }));
    const c = new AutoComplyClient("https://api.test", store, f);
    await c.login("a@b.c", "pw");
    expect(await c.isSignedIn()).toBe(true);
    expect(await c.request("/v1/dashboard")).toEqual({ ok: true });
    expect(f.mock.calls[1]![1].headers.authorization).toBe("Bearer a1");
  });

  it("refreshes once on 401, shares the refresh between concurrent calls, and retries", async () => {
    const store = memoryStore();
    store.data.set("ac_at", "old"); store.data.set("ac_rt", "r1");
    let refreshCalls = 0;
    const f = vi.fn(async (url: string, init: { headers: Record<string, string> }) => {
      if (url.endsWith("/v1/auth/refresh")) { refreshCalls++; return res(200, { accessToken: "new", refreshToken: "r2" }); }
      return init.headers.authorization === "Bearer new" ? res(200, { ok: url }) : res(401, { error: "UNAUTHENTICATED" });
    });
    const c = new AutoComplyClient("https://api.test", store, f);
    const [a, b] = await Promise.all([c.request("/v1/a"), c.request("/v1/b")]);
    expect(a).toEqual({ ok: "https://api.test/v1/a" });
    expect(b).toEqual({ ok: "https://api.test/v1/b" });
    expect(refreshCalls).toBe(1);
    expect(store.data.get("ac_rt")).toBe("r2");
  });

  it("clears tokens and signals expiry when refresh fails; maps API errors", async () => {
    const store = memoryStore();
    store.data.set("ac_at", "old"); store.data.set("ac_rt", "r1");
    const f = vi.fn(async (url: string) => (url.endsWith("/refresh") ? res(401, { error: "INVALID_REFRESH" }) : res(401, {})));
    const c = new AutoComplyClient("https://api.test", store, f);
    await expect(c.request("/v1/x")).rejects.toBeInstanceOf(SessionExpiredError);
    expect(await c.isSignedIn()).toBe(false);
    const c2 = new AutoComplyClient("https://api.test", memoryStore(), vi.fn().mockResolvedValue(res(402, { error: "ENTITLEMENT_FEATURE" })));
    await expect(c2.request("/v1/hr/employees")).rejects.toMatchObject({ status: 402, code: "ENTITLEMENT_FEATURE" } satisfies Partial<ApiError>);
    expect(sar(123456)).toBe("1,234.56 ر.س");
  });
});
