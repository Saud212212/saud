import { describe, expect, it, vi } from "vitest";
import { AutoComplyClient, type TokenStore } from "../src/client";
import { ageingTotal, buildSimplifiedInvoice, daysLabel, errorAr, normalizeNumber, toHalalas } from "../src/logic";

describe("number input", () => {
  it("accepts Arabic-Indic digits and comma decimals", () => {
    expect(normalizeNumber("١٢٥٫٥")).toBe("125.5");
    expect(normalizeNumber("۳,۲۵")).toBe("3.25");
    expect(toHalalas("١٢٥٫٥")).toBe(12550);
    expect(toHalalas("10")).toBe(1000);
    expect(toHalalas("0.07")).toBe(7);
  });
  it("rejects more than 2 decimals, signs and text", () => {
    for (const bad of ["1.234", "-5", "abc", "", "1e3"]) expect(toHalalas(bad)).toBeNull();
  });
});

describe("simplified invoice draft", () => {
  it("builds the payload and a VAT preview", () => {
    const r = buildSimplifiedInvoice([{ name: " قهوة ", quantity: "2", unitPrice: "12.50" }, { name: "كيك", quantity: "١", unitPrice: "20" }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload).toEqual({ profile: "simplified", lines: [{ name: "قهوة", quantity: 2, unitPrice: "12.50" }, { name: "كيك", quantity: 1, unitPrice: "20.00" }] });
    expect(r.preview).toEqual({ net: 4500, vat: 675, total: 5175 });
  });
  it("reports the first problem of each bad line", () => {
    const r = buildSimplifiedInvoice([{ name: "", quantity: "1", unitPrice: "5" }, { name: "x", quantity: "0", unitPrice: "5" }, { name: "y", quantity: "1", unitPrice: "5.555" }]);
    expect(r).toEqual({ ok: false, errors: [{ index: 0, error: "NAME" }, { index: 1, error: "QUANTITY" }, { index: 2, error: "PRICE" }] });
    expect(buildSimplifiedInvoice([]).ok).toBe(false);
  });
});

describe("labels", () => {
  it("formats days and errors", () => {
    expect(daysLabel(0)).toBe("اليوم");
    expect(daysLabel(5)).toBe("بعد 5 يوم");
    expect(daysLabel(-3)).toBe("متأخر 3 يوم");
    expect(errorAr("ENTITLEMENT_FEATURE")).toContain("خطتك");
    expect(errorAr("SOMETHING_NEW")).toBe("حدث خطأ، حاول مرة أخرى");
    expect(ageingTotal({ a: 1, b: 2 })).toBe(3);
  });
});

describe("two-factor sign-in", () => {
  const store = (): TokenStore & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); }, remove: async (k) => { data.delete(k); } };
  };
  const res = (status: number, body: unknown) => ({ status, json: async () => body });

  it("returns the MFA token instead of a session, then verifies a code", async () => {
    const st = store();
    const f = vi.fn()
      .mockResolvedValueOnce(res(200, { mfaRequired: true, mfaToken: "m".repeat(30) }))
      .mockResolvedValueOnce(res(200, { accessToken: "a", refreshToken: "r" }));
    const c = new AutoComplyClient("https://api.test", st, f);
    expect(await c.login("a@b.c", "pw")).toEqual({ mfaToken: "m".repeat(30) });
    expect(await c.isSignedIn()).toBe(false);
    await c.verifyMfa("m".repeat(30), " 123 456 ");
    expect(JSON.parse(f.mock.calls[1]![1].body)).toEqual({ mfaToken: "m".repeat(30), code: "123456" });
    expect(await c.isSignedIn()).toBe(true);
  });

  it("sends anything that is not 6 digits as a recovery code and maps errors", async () => {
    const f = vi.fn().mockResolvedValueOnce(res(401, { error: "MFA_CODE_INVALID" }));
    const c = new AutoComplyClient("https://api.test", store(), f);
    await expect(c.verifyMfa("t".repeat(30), "abcd-efgh")).rejects.toMatchObject({ code: "MFA_CODE_INVALID" });
    expect(JSON.parse(f.mock.calls[0]![1].body)).toEqual({ mfaToken: "t".repeat(30), recoveryCode: "abcd-efgh" });
  });
});
