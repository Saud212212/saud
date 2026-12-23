import { halalas, toSarString, type Halalas } from "./money.js";

/**
 * Wage Protection System (WPS / Mudad): payroll file, IBAN checks, GOSI wage matching and
 * late-salary detection. Banks each publish their own salary-file template, so the file is
 * produced through a formatter; the generic CSV here carries every field those templates use.
 * نظام حماية الأجور: ملف الرواتب والتحقق من الآيبان ومطابقة التأمينات واكتشاف تأخر الرواتب.
 */

/** Saudi IBAN: "SA" + 2 check digits + 2-digit bank code + 18 account characters (24 total). */
export function isValidSaudiIban(raw: string): boolean {
  const iban = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^SA\d{2}\d{2}[A-Z0-9]{18}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (const ch of rearranged) {
    const v = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

/** Two-digit SAMA bank code inside the IBAN. / رمز البنك داخل الآيبان. */
export function ibanBankCode(iban: string): string {
  return iban.replace(/\s+/g, "").slice(4, 6);
}

export interface PayrollLine {
  readonly employeeId: string;
  readonly fullName: string;
  /** National ID or Iqama number. / رقم الهوية أو الإقامة. */
  readonly idNumber: string;
  readonly iban: string;
  readonly basic: number;
  readonly housing: number;
  readonly otherAllowances: number;
  readonly deductions: number;
}

export interface PayrollLineResult extends PayrollLine {
  readonly gross: Halalas;
  readonly net: Halalas;
  readonly issues: readonly ("INVALID_IBAN" | "MISSING_ID" | "NEGATIVE_NET")[];
}

export function computePayroll(lines: readonly PayrollLine[]) {
  const rows: PayrollLineResult[] = lines.map((l) => {
    const gross = l.basic + l.housing + l.otherAllowances;
    const net = gross - l.deductions;
    const issues: PayrollLineResult["issues"][number][] = [];
    if (!isValidSaudiIban(l.iban)) issues.push("INVALID_IBAN");
    if (!/^[12]\d{9}$/.test(l.idNumber)) issues.push("MISSING_ID");
    if (net < 0) issues.push("NEGATIVE_NET");
    return { ...l, gross: halalas(gross), net: halalas(net), issues };
  });
  return {
    rows,
    totalGross: halalas(rows.reduce((s, r) => s + r.gross, 0)),
    totalNet: halalas(rows.reduce((s, r) => s + r.net, 0)),
    blocking: rows.filter((r) => r.issues.length > 0).length,
  };
}

/** A bank-specific salary file formatter. / منسّق ملف الرواتب الخاص بكل بنك. */
export interface SalaryFileFormatter {
  readonly id: string;
  readonly fileName: (period: string) => string;
  format(input: { employerCr: string; employerMolId: string | null; period: string; payDate: Date; rows: readonly PayrollLineResult[] }): string;
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Generic WPS CSV with all fields bank templates ask for. / ملف CSV عام بكل الحقول المطلوبة. */
export const GENERIC_WPS_CSV: SalaryFileFormatter = {
  id: "generic-csv",
  fileName: (p) => `wps-${p}.csv`,
  format({ employerCr, employerMolId, period, payDate, rows }) {
    const header = ["EmployerCR", "EmployerMolId", "Period", "PayDate", "EmployeeId", "IdNumber", "Name", "IBAN", "BankCode", "Basic", "Housing", "OtherAllowances", "Deductions", "NetSalary"];
    const lines = rows.map((r) => [
      employerCr, employerMolId ?? "", period, payDate.toISOString().slice(0, 10), r.employeeId, r.idNumber, r.fullName,
      r.iban.replace(/\s+/g, "").toUpperCase(), ibanBankCode(r.iban), toSarString(r.basic), toSarString(r.housing),
      toSarString(r.otherAllowances), toSarString(r.deductions), toSarString(r.net),
    ].map(String).map(csvCell).join(","));
    return [header.join(","), ...lines].join("\r\n") + "\r\n";
  },
};

/**
 * Compare paid wages with the wage registered at GOSI. A gap means either under-registration
 * (GOSI risk) or the payroll is wrong; both are flagged.
 * مطابقة الأجر المدفوع مع الأجر المسجّل في التأمينات.
 */
export interface GosiWageCheck {
  readonly employeeId: string;
  readonly paidBasicPlusHousing: number;
  readonly gosiRegisteredWage: number | null;
}

export function gosiWageMismatches(rows: readonly GosiWageCheck[], toleranceHalalas = 100) {
  return rows
    .filter((r) => r.gosiRegisteredWage === null || Math.abs(r.paidBasicPlusHousing - r.gosiRegisteredWage) > toleranceHalalas)
    .map((r) => ({
      employeeId: r.employeeId,
      paid: halalas(r.paidBasicPlusHousing),
      registered: r.gosiRegisteredWage === null ? null : halalas(r.gosiRegisteredWage),
      kind: r.gosiRegisteredWage === null ? ("NOT_REGISTERED" as const) : r.paidBasicPlusHousing > r.gosiRegisteredWage ? ("UNDER_REGISTERED" as const) : ("OVER_REGISTERED" as const),
    }));
}

/**
 * Salary for a period is due by the configured day of the following month (default: day 1,
 * i.e. by month end). Returns days late (0 when on time or not yet due).
 * تأخر الرواتب: عدد الأيام بعد تاريخ الاستحقاق.
 */
export function salaryDueDate(period: string, dueDayNextMonth = 1): Date {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) throw new RangeError("period must be YYYY-MM");
  return new Date(Date.UTC(Number(m[1]), Number(m[2]), dueDayNextMonth));
}

export function salaryDaysLate(period: string, paidAt: Date | null, now: Date, dueDayNextMonth = 1): number {
  const due = salaryDueDate(period, dueDayNextMonth);
  const ref = paidAt ?? now;
  const days = Math.floor((ref.getTime() - due.getTime()) / 86_400_000);
  return Math.max(0, days);
}
