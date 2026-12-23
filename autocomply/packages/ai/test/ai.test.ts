import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { fromSar } from "@autocomply/compliance-core";
import { buildQr } from "@autocomply/zatca";
import {
  answerQuestion, OpenAiCompatibleModel, parseInvoiceText, parseZatcaQr, predictNitaqatDowngrade, retrieve, reviewInvoices,
  savingsOpportunities, TesseractCliEngine, type ChatModel, type InvoiceForReview,
} from "../src/index.js";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const now = d("2026-12-14");

const inv = (over: Partial<InvoiceForReview> = {}): InvoiceForReview => ({
  id: Math.random().toString(36).slice(2), number: "INV-1", profile: "simplified", kind: "invoice", status: "REPORTED", issuedAt: d("2026-12-01"),
  customerName: "عميل", customerVatNumber: null, billingReference: null, totalExclVat: fromSar(100), totalVat: fromSar(15),
  lines: [{ netAmount: fromSar(100), vatAmount: fromSar(15), vatRateBp: 1500, category: "S" }], ...over,
});

describe("invoice review", () => {
  it("flags arithmetic, missing data, ZATCA status, duplicates and outliers", () => {
    const codes = (xs: InvoiceForReview[]) => reviewInvoices(xs, now).map((f) => f.code);
    expect(codes([inv({ lines: [{ netAmount: fromSar(100), vatAmount: fromSar(10), vatRateBp: 1500, category: "S" }], totalVat: fromSar(10) })])).toEqual(["VAT_LINE_MISMATCH"]);
    expect(codes([inv({ totalExclVat: fromSar(90) })])).toEqual(["TOTAL_MISMATCH"]);
    expect(codes([inv({ profile: "standard" })])).toEqual(["STANDARD_WITHOUT_BUYER_VAT"]);
    expect(codes([inv({ kind: "credit_note" })])).toEqual(["NOTE_WITHOUT_REFERENCE"]);
    expect(codes([inv({ status: "PENDING_RETRY", issuedAt: d("2026-12-13") })])).toEqual(["UNREPORTED_OVER_20H"]);
    expect(codes([inv({ status: "REJECTED" })])).toEqual(["REJECTED_BY_ZATCA"]);
    expect(codes([inv({ number: "A" }), inv({ number: "B", issuedAt: new Date(d("2026-12-01").getTime() + 3_600_000) })])).toEqual(["POSSIBLE_DUPLICATE"]);
    const many = Array.from({ length: 12 }, (_, i) => inv({ number: `N${i}`, customerName: `c${i}`, totalExclVat: fromSar(100 + i), lines: [{ netAmount: fromSar(100 + i), vatAmount: Math.round(fromSar(100 + i) * 0.15), vatRateBp: 1500, category: "S" }], totalVat: Math.round(fromSar(100 + i) * 0.15) }));
    const big = inv({ number: "BIG", customerName: "x", totalExclVat: fromSar(90000), totalVat: fromSar(13500), lines: [{ netAmount: fromSar(90000), vatAmount: fromSar(13500), vatRateBp: 1500, category: "S" }] });
    expect(codes([...many, big])).toEqual(["AMOUNT_OUTLIER"]);
  });
});

describe("risk predictions", () => {
  it("finds the departure that drops the Nitaqat band", () => {
    const sa = (id: string, leavesAt?: Date) => ({ id, national: true, gosiWage: fromSar(5000), active: true, leavesAt: leavesAt ?? null });
    const ex = (id: string) => ({ id, national: false, gosiWage: fromSar(2000), active: true });
    const workers = [sa("a"), sa("b", d("2027-01-28")), sa("c", d("2027-02-10")), ...Array.from({ length: 7 }, (_, i) => ex(`x${i}`))];
    const p = predictNitaqatDowngrade(workers, { LOW_GREEN: 10, MID_GREEN: 20, HIGH_GREEN: 30, PLATINUM: 40 }, now);
    expect(p).toMatchObject({ code: "NITAQAT_DOWNGRADE", inDays: 45 }); // 30% → 22.2% (MID) on 28 Jan
    expect(p?.messageAr).toContain("خلال 45 يوم");
  });
  it("quantifies savings from the data", () => {
    const s = savingsOpportunities({ nonDeductibleInputVat: fromSar(300), whtPaidWithoutTreaty: [{ country: "FR", amount: fromSar(1000), tax: fromSar(150) }], treatyCountries: new Set(["FR"]), vatDue: fromSar(10000), vatDaysLeft: 3, halfCountSaudis: 2 });
    expect(s.map((x) => x.code)).toEqual(["RECOVER_INPUT_VAT", "WHT_TREATY_RELIEF", "AVOID_LATE_PAYMENT", "NITAQAT_WAGE_UPLIFT"]);
    expect(s[2]!.amount).toBe(fromSar(500));
  });
});

describe("purchase capture", () => {
  it("reads a ZATCA QR code", () => {
    const qr = buildQr({ sellerName: "مؤسسة النور", vatNumber: "310122393500003", timestamp: "2026-11-20T10:00:00", totalWithVat: "1150.00", vatTotal: "150.00" });
    expect(parseZatcaQr(qr)).toMatchObject({ supplierName: "مؤسسة النور", supplierVatNumber: "310122393500003", issueDate: "2026-11-20", totalInclVat: fromSar(1150), vatAmount: fromSar(150), netAmount: fromSar(1000), confidence: 1 });
  });
  it("extracts fields from Arabic text with Arabic-Indic digits", () => {
    const t = parseInvoiceText("شركة الأمل للتجارة\nفاتورة ضريبية\nرقم الفاتورة: A-77\nالتاريخ ٢٠٢٦/١١/٠٣\nالرقم الضريبي ٣١٠١٢٢٣٩٣٥٠٠٠٠٣\nالإجمالي غير شامل الضريبة ٢٬٠٠٠٫٠٠\nضريبة القيمة المضافة ٣٠٠٫٠٠\nالإجمالي شامل الضريبة ٢٬٣٠٠٫٠٠");
    expect(t).toMatchObject({ supplierName: "شركة الأمل للتجارة", supplierVatNumber: "310122393500003", invoiceNumber: "A-77", issueDate: "2026-11-03", netAmount: fromSar(2000), vatAmount: fromSar(300), totalInclVat: fromSar(2300) });
  });
  const hasTesseract = (() => { try { execFileSync("tesseract", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();
  it.skipIf(!hasTesseract)("runs real OCR on a scanned invoice", async () => {
    const text = await new TesseractCliEngine().recognize(readFileSync(new URL("./fixtures/purchase-invoice.png", import.meta.url)), "image/png");
    expect(parseInvoiceText(text)).toMatchObject({ supplierVatNumber: "310122393500003", invoiceNumber: "INV-2026-0042", issueDate: "2026-11-20", totalInclVat: fromSar(1150), vatAmount: fromSar(150), netAmount: fromSar(1000) });
  }, 60_000);
  it("rejects unsupported file types before calling OCR", async () => {
    await expect(new TesseractCliEngine().recognize(Buffer.from("x"), "application/pdf")).rejects.toThrow(/Unsupported/);
  });
});

describe("assistant", () => {
  it("retrieves Arabic knowledge despite prefixes and spelling variants", () => {
    expect(retrieve("متى موعد تقديم الاقرار الضريبي؟")[0]?.id).toBe("vat-filing");
    expect(retrieve("كيف يحتسب السعودي في نطاقات اذا راتبه 3500")[0]?.id).toBe("nitaqat-count");
    expect(retrieve("ما هي الضريبة على الإتاوات لغير المقيم")[0]?.id).toBe("wht-rates");
    expect(retrieve("وصفة كبسة")).toEqual([]);
  });
  it("grounds the model with references and tenant facts, and falls back without a model", async () => {
    const seen: string[] = [];
    const model: ChatModel = { id: "fake", complete: async (m) => { seen.push(m[0]!.content); return "إجابة"; } };
    const r = await answerQuestion("ما هي غرامة التأخر في سداد الضريبة؟", { lines: ["الضريبة المستحقة لهذه الفترة 4,200 ريال"] }, model);
    expect(r).toMatchObject({ answer: "إجابة", grounded: true, model: "fake" });
    expect(seen[0]).toContain("5٪ من الضريبة غير المسددة");
    expect(seen[0]).toContain("4,200");
    const fb = await answerQuestion("ما هي غرامة التأخر في سداد الضريبة؟", { lines: [] }, null);
    expect(fb.model).toBeNull();
    expect(fb.answer).toContain("5٪");
    const failing: ChatModel = { id: "down", complete: async () => { throw new Error("down"); } };
    expect((await answerQuestion("نسبة ضريبة القيمة المضافة", { lines: [] }, failing)).model).toBeNull();
  });
  it("calls an OpenAI-compatible endpoint", async () => {
    const f = vi.fn().mockResolvedValue({ status: 200, json: async () => ({ choices: [{ message: { content: "مرحبا" } }] }) });
    const m = new OpenAiCompatibleModel("key", "gpt-4o", "https://llm.example/v1", f);
    expect(await m.complete([{ role: "user", content: "x" }])).toBe("مرحبا");
    expect(f.mock.calls[0]![0]).toBe("https://llm.example/v1/chat/completions");
    expect(JSON.parse(f.mock.calls[0]![1].body).model).toBe("gpt-4o");
  });
});
