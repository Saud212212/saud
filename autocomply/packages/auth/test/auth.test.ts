import { describe, expect, it } from "vitest";
import {
  can, checkEntitlement, checkPasswordPolicy, hashPassword, issueAccessToken, priceWithVat, verifyAccessToken, verifyPassword,
} from "../src/index.js";

const SECRET = "test-secret-that-is-at-least-32-characters-long";

describe("password", () => {
  it("hashes and verifies", async () => {
    const h = await hashPassword("correct horse 123");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse 123", h)).toBe(true);
    expect(await verifyPassword("wrong horse 123", h)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });
  it("enforces policy", () => {
    expect(checkPasswordPolicy("short1")).not.toHaveLength(0);
    expect(checkPasswordPolicy("longenoughpassword")).not.toHaveLength(0);
    expect(checkPasswordPolicy("كلمة مرور قوية 2026")).toHaveLength(0);
  });
});

describe("tokens", () => {
  it("round-trips claims", async () => {
    const t = await issueAccessToken({ userId: "u1", tenantId: "t1", role: "ACCOUNTANT" }, SECRET);
    await expect(verifyAccessToken(t, SECRET)).resolves.toEqual({ userId: "u1", tenantId: "t1", role: "ACCOUNTANT" });
  });
  it("rejects wrong secret, expiry and alg=none", async () => {
    const t = await issueAccessToken({ userId: "u1", tenantId: "t1", role: "OWNER" }, SECRET);
    await expect(verifyAccessToken(t, `${SECRET}x`)).rejects.toThrow(/Invalid token/);
    const expired = await issueAccessToken({ userId: "u1", tenantId: "t1", role: "OWNER" }, SECRET, -10);
    await expect(verifyAccessToken(expired, SECRET)).rejects.toThrow(/expired/);
    const [, payload] = t.split(".");
    const none = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${payload}.`;
    await expect(verifyAccessToken(none, SECRET)).rejects.toThrow();
  });
  it("rejects short secrets", async () => {
    await expect(issueAccessToken({ userId: "u", tenantId: "t", role: "OWNER" }, "short")).rejects.toThrow();
  });
});

describe("rbac", () => {
  it("applies the matrix", () => {
    expect(can("OWNER", "billing:manage")).toBe(true);
    expect(can("ADMIN", "billing:manage")).toBe(false);
    expect(can("VIEWER", "invoice:write")).toBe(false);
    expect(can("ACCOUNTANT", "invoice:submit")).toBe(true);
  });
});

describe("plans", () => {
  const now = new Date("2026-12-10T00:00:00Z");
  const active = { planId: "BASIC" as const, status: "ACTIVE" as const, currentPeriodEnd: new Date("2026-12-31T00:00:00Z") };
  it("gates features and quotas", () => {
    expect(checkEntitlement(active, now, { feature: "einvoicing" })).toEqual({ ok: true });
    expect(checkEntitlement(active, now, { feature: "gosi" })).toEqual({ ok: false, reason: "feature" });
    expect(checkEntitlement(active, now, { invoicesThisMonth: 100 })).toEqual({ ok: false, reason: "invoice_quota" });
    expect(checkEntitlement({ ...active, planId: "ENTERPRISE" }, now, { invoicesThisMonth: 1e6 })).toEqual({ ok: true });
  });
  it("honours past-due grace", () => {
    const pd = { ...active, status: "PAST_DUE" as const, currentPeriodEnd: new Date("2026-12-05T00:00:00Z") };
    expect(checkEntitlement(pd, now, {})).toEqual({ ok: true });
    expect(checkEntitlement(pd, new Date("2026-12-13T00:00:00Z"), {})).toEqual({ ok: false, reason: "inactive" });
  });
  it("adds VAT to price", () => {
    expect(priceWithVat("BASIC")).toBe(34385);
  });
});
