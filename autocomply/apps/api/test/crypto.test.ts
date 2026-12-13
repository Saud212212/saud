import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, hashToken, newRefreshToken } from "../src/crypto.js";
import { complianceScore } from "../src/routes/dashboard.js";

describe("secret encryption", () => {
  const key = randomBytes(32).toString("base64");
  it("round-trips and detects tampering", () => {
    const c = encryptSecret("private-key", key);
    expect(decryptSecret(c, key)).toBe("private-key");
    const parts = c.split(".");
    const tampered = [...parts.slice(0, 3), Buffer.from("xxxx").toString("base64")].join(".");
    expect(() => decryptSecret(tampered, key)).toThrow();
    expect(() => decryptSecret(c, randomBytes(32).toString("base64"))).toThrow();
  });
  it("stores only token hashes", () => {
    const t = newRefreshToken();
    expect(t.hash).toBe(hashToken(t.token));
    expect(t.hash).not.toContain(t.token);
  });
});

describe("compliance score", () => {
  it("deducts transparently", () => {
    expect(complianceScore({ egsOnboarded: true, rejected: 0, pendingRetry: 0, subscriptionActive: true, vatDaysLeft: 30 }).score).toBe(100);
    expect(complianceScore({ egsOnboarded: false, rejected: 5, pendingRetry: 2, subscriptionActive: false, vatDaysLeft: 2 }).score).toBe(10);
  });
});
