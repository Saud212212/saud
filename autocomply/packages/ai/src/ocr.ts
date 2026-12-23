import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { isValidVatNumber } from "@autocomply/compliance-core";
import { decodeTlv } from "@autocomply/zatca";

/**
 * Purchase-invoice capture: read text from a scan (OCR) or the ZATCA QR payload, then extract the
 * fields needed to record a purchase with input VAT.
 * قراءة فواتير المشتريات: نص الصورة أو رمز QR الخاص بالهيئة، ثم استخراج الحقول.
 */
export interface OcrEngine {
  recognize(image: Buffer, mime: string): Promise<string>;
}

const run = promisify(execFile);

/** Local Tesseract (ara+eng) via execFile — no shell, no network. / تيسراكت محلياً. */
export class TesseractCliEngine implements OcrEngine {
  constructor(private readonly binary = "tesseract", private readonly langs = "ara+eng") {}
  async recognize(image: Buffer, mime: string): Promise<string> {
    const ext = mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpg" : mime === "image/tiff" ? "tif" : null;
    if (!ext) throw new Error("Unsupported image type (png, jpeg, tiff)");
    const dir = await mkdtemp(join(tmpdir(), "ocr-"));
    try {
      const file = join(dir, `in.${ext}`);
      await writeFile(file, image, { mode: 0o600 });
      const { stdout } = await run(this.binary, [file, "stdout", "-l", this.langs, "--psm", "6"], { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
      return stdout;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

export interface ExtractedInvoice {
  readonly supplierName: string | null;
  readonly supplierVatNumber: string | null;
  readonly invoiceNumber: string | null;
  readonly issueDate: string | null;
  /** Halalas. */
  readonly totalInclVat: number | null;
  readonly vatAmount: number | null;
  readonly netAmount: number | null;
  readonly source: "QR" | "TEXT";
  /** 0–1: share of the key fields found. / نسبة الحقول المستخرجة. */
  readonly confidence: number;
}

const toHalalas = (s: string): number | null => {
  const clean = s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[٬,\s]/g, "").replace("٫", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [w, f = ""] = clean.split(".");
  return Number(w) * 100 + Number(f.padEnd(2, "0"));
};

const confidence = (e: Omit<ExtractedInvoice, "confidence" | "source">) =>
  [e.supplierVatNumber, e.issueDate, e.totalInclVat, e.vatAmount].filter((v) => v !== null).length / 4;

/**
 * Decode the base64 TLV QR printed on every ZATCA-compliant invoice (tags 1–5).
 * فك رمز QR: اسم البائع، الرقم الضريبي، التاريخ، الإجمالي، الضريبة.
 */
export function parseZatcaQr(base64: string): ExtractedInvoice {
  const fields = new Map(decodeTlv(Buffer.from(base64.trim(), "base64")).map((f) => [f.tag, f.value.toString("utf8")]));
  const total = fields.get(4) ? toHalalas(fields.get(4)!) : null;
  const vat = fields.get(5) ? toHalalas(fields.get(5)!) : null;
  const ts = fields.get(3) ?? null;
  const vatNo = fields.get(2) ?? null;
  const e = {
    supplierName: fields.get(1) ?? null,
    supplierVatNumber: vatNo && isValidVatNumber(vatNo) ? vatNo : null,
    invoiceNumber: null,
    issueDate: ts ? ts.slice(0, 10) : null,
    totalInclVat: total,
    vatAmount: vat,
    netAmount: total !== null && vat !== null ? total - vat : null,
  };
  return { ...e, source: "QR", confidence: confidence(e) };
}

/**
 * Heuristic field extraction from OCR text (Arabic or English labels).
 * استخراج الحقول من نص OCR بالعربي أو الإنجليزي.
 */
export function parseInvoiceText(raw: string): ExtractedInvoice {
  const text = raw.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const vatNumbers = [...text.matchAll(/(?<!\d)3\d{13}3(?!\d)/g)].map((m) => m[0]);
  const amount = "([\\d٬,]+(?:[.٫]\\d{1,2})?)";
  const find = (labels: string[]) => {
    for (const line of lines) {
      if (labels.some((l) => line.toLowerCase().includes(l))) {
        const nums = [...line.matchAll(new RegExp(amount, "g"))].map((m) => toHalalas(m[1]!)).filter((n): n is number => n !== null && n > 0);
        if (nums.length) return nums[nums.length - 1]!;
      }
    }
    return null;
  };
  const total = find(["الإجمالي شامل", "الاجمالي شامل", "total amount", "total incl", "grand total", "المبلغ الإجمالي", "الإجمالي المستحق", "total due"]);
  const vat = find(["ضريبة القيمة المضافة", "إجمالي الضريبة", "اجمالي الضريبة", "vat amount", "total vat", "vat 15", "vat (15"]);
  const net = find(["الإجمالي غير شامل", "الاجمالي غير شامل", "المجموع قبل الضريبة", "subtotal", "total excl", "taxable amount"]);
  const date = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text) ?? /(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(text);
  let issueDate: string | null = null;
  if (date) {
    const [y, m, d] = date[1]!.length === 4 ? [date[1]!, date[2]!, date[3]!] : [date[3]!, date[2]!, date[1]!];
    issueDate = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  const invNo = /(?:invoice\s*(?:no|number|#)|رقم\s*الفاتورة)\s*[:#.]?\s*([A-Za-z0-9-]{2,30})/i.exec(text)?.[1] ?? null;
  const supplierName = lines.find((l) => /[\p{L}]{3,}/u.test(l) && !/فاتورة|invoice|tax|ضريب/i.test(l)) ?? null;
  const e = {
    supplierName,
    supplierVatNumber: vatNumbers[0] ?? null,
    invoiceNumber: invNo,
    issueDate,
    totalInclVat: total,
    vatAmount: vat,
    netAmount: net ?? (total !== null && vat !== null ? total - vat : null),
  };
  return { ...e, source: "TEXT", confidence: confidence(e) };
}
