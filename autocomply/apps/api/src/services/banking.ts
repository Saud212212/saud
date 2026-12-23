import { createHash } from "node:crypto";
import { fromSar } from "@autocomply/compliance-core";
import type { BankTxData } from "../store/modules-types.js";

/**
 * Bank data in: (1) statement CSV export, available to every customer today; (2) an Open Banking
 * account-information feed, which in Saudi Arabia requires a SAMA-licensed provider. The second is
 * a port: without a licensed partner configured it reports itself as unavailable.
 * إدخال الحركات البنكية: ملف كشف الحساب متاح الآن، والخدمات المصرفية المفتوحة تتطلب مزوداً مرخصاً من ساما.
 */
export class StatementParseError extends Error {
  constructor(public readonly line: number, message: string) {
    super(`line ${line}: ${message}`);
    this.name = "StatementParseError";
  }
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const HEADER_ALIASES: Record<string, string[]> = {
  date: ["date", "booking date", "transaction date", "value date", "التاريخ", "تاريخ العملية"],
  description: ["description", "details", "narrative", "الوصف", "البيان", "التفاصيل"],
  amount: ["amount", "المبلغ"],
  debit: ["debit", "withdrawal", "مدين", "سحب"],
  credit: ["credit", "deposit", "دائن", "إيداع", "ايداع"],
  reference: ["reference", "ref", "المرجع", "رقم المرجع"],
};

const parseDate = (s: string, line: number): Date => {
  const v = s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(v);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(v);
  if (m) return new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
  throw new StatementParseError(line, `unrecognised date "${s}"`);
};

const money = (s: string, line: number): number => {
  const v = s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[\s,٬]|SAR|ر\.س/g, "").replace("٫", ".");
  if (v === "" || v === "-") return 0;
  const neg = /^\(.*\)$/.test(v) || v.startsWith("-");
  const num = v.replace(/[()\-+]/g, "");
  try {
    const h = fromSar(num.includes(".") ? num.replace(/(\.\d{2})\d+$/, "$1") : num);
    return neg ? -h : h;
  } catch {
    throw new StatementParseError(line, `unrecognised amount "${s}"`);
  }
};

/** Parse a bank statement CSV (Arabic or English headers). / قراءة ملف كشف الحساب. */
export function parseStatementCsv(csv: string, maxRows = 5_000): BankTxData[] {
  const lines = csv.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length < 2) throw new StatementParseError(1, "file has no transactions");
  if (lines.length - 1 > maxRows) throw new StatementParseError(1, `too many rows (max ${maxRows})`);
  const header = splitCsv(lines[0]!).map((h) => h.toLowerCase());
  const col = (k: string) => header.findIndex((h) => HEADER_ALIASES[k]!.includes(h));
  const iDate = col("date"), iDesc = col("description"), iAmt = col("amount"), iDr = col("debit"), iCr = col("credit"), iRef = col("reference");
  if (iDate < 0 || iDesc < 0 || (iAmt < 0 && (iDr < 0 || iCr < 0))) throw new StatementParseError(1, "needs date, description and amount (or debit/credit) columns");
  return lines.slice(1).map((l, idx) => {
    const c = splitCsv(l);
    const n = idx + 2;
    const amount = iAmt >= 0 ? money(c[iAmt] ?? "", n) : money(c[iCr] ?? "", n) - Math.abs(money(c[iDr] ?? "", n));
    const bookedAt = parseDate(c[iDate] ?? "", n);
    const description = (c[iDesc] ?? "").slice(0, 500);
    const reference = iRef >= 0 ? (c[iRef] ?? "").slice(0, 100) || null : null;
    // Stable id so re-importing the same statement never duplicates rows. / معرف ثابت يمنع التكرار.
    const externalId = createHash("sha256").update(`${bookedAt.toISOString()}|${amount}|${description}|${reference ?? ""}|${idx}`).digest("hex").slice(0, 32);
    return { bookedAt, amount, description, reference, externalId, source: "IMPORT" as const };
  });
}

/** Account-information provider (SAMA Open Banking). / مزود معلومات الحساب. */
export interface OpenBankingProvider {
  readonly available: boolean;
  readonly name: string;
  /** Start the customer consent journey at the bank; returns the URL to redirect to. */
  createConsent(tenantId: string, redirectUrl: string): Promise<{ consentUrl: string }>;
  fetchTransactions(tenantId: string, since: Date): Promise<BankTxData[]>;
}

export class NotConfiguredOpenBanking implements OpenBankingProvider {
  readonly available = false;
  readonly name = "not-configured";
  async createConsent(): Promise<{ consentUrl: string }> {
    throw new Error("Open Banking requires a SAMA-licensed account-information provider; none is configured");
  }
  async fetchTransactions(): Promise<BankTxData[]> {
    return [];
  }
}
