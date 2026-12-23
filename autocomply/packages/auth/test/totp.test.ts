import { describe, expect, it } from "vitest";
import {
  base32Decode, base32Encode, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, issueAccessToken, issueMfaToken,
  otpauthUri, totpCode, verifyAccessToken, verifyMfaToken, verifyTotp,
} from "../src/index.js";

// RFC 6238 Appendix B (SHA-1 seed "12345678901234567890"), last 6 of the 8-digit values.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));
const SECRET = "test-secret-that-is-at-least-32-characters";

describe("TOTP", () => {
  it("matches the RFC 6238 test vectors", () => {
    expect(RFC_SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(totpCode(RFC_SECRET, new Date(59_000))).toBe("287082");
    expect(totpCode(RFC_SECRET, new Date(1_111_111_109_000))).toBe("081804");
    expect(totpCode(RFC_SECRET, new Date(1_234_567_890_000))).toBe("005924");
    expect(totpCode(RFC_SECRET, new Date(20_000_000_000_000))).toBe("353130");
  });

  it("round-trips base32 and accepts ±1 step, never a replayed step", () => {
    const s = generateTotpSecret();
    expect(base32Encode(base32Decode(s))).toBe(s);
    const now = new Date("2026-12-23T10:00:15Z");
    const prev = totpCode(s, new Date(now.getTime() - 30_000));
    const step = verifyTotp(s, prev, now);
    expect(step).not.toBeNull();
    expect(verifyTotp(s, prev, now, step)).toBeNull(); // replay refused
    expect(verifyTotp(s, totpCode(s, new Date(now.getTime() - 90_000)), now)).toBeNull(); // too old
    expect(verifyTotp(s, "12345", now)).toBeNull();
  });

  it("builds an otpauth URI and hashes recovery codes case-insensitively", () => {
    expect(otpauthUri("ABC", "a@b.sa")).toBe("otpauth://totp/AutoComply.sa%3Aa%40b.sa?secret=ABC&issuer=AutoComply.sa&algorithm=SHA1&digits=6&period=30");
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    expect(hashRecoveryCode(codes[0]!.toLowerCase().replace("-", ""))).toBe(hashRecoveryCode(codes[0]!));
  });

  it("MFA tokens and access tokens are not interchangeable", async () => {
    const mfa = await issueMfaToken("u1", "t1", SECRET);
    expect(await verifyMfaToken(mfa, SECRET)).toEqual({ userId: "u1", tenantId: "t1" });
    await expect(verifyAccessToken(mfa, SECRET)).rejects.toThrow();
    const at = await issueAccessToken({ userId: "u1", tenantId: "t1", role: "OWNER" }, SECRET);
    await expect(verifyMfaToken(at, SECRET)).rejects.toThrow();
  });
});
