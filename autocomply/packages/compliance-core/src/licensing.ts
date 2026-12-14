import { daysUntil } from "./deadlines.js";

/**
 * Licence and permit tracker: commercial registration, chamber membership, municipal (Balady)
 * licence, civil-defence certificate, iqamas and work permits.
 * متتبع التراخيص: السجل التجاري والغرفة والبلدية والدفاع المدني والإقامات ورخص العمل.
 */
export type LicenseType = "COMMERCIAL_REGISTRATION" | "CHAMBER" | "MUNICIPALITY" | "CIVIL_DEFENSE" | "IQAMA" | "WORK_PERMIT" | "OTHER";

export const LICENSE_LABELS_AR: Readonly<Record<LicenseType, string>> = {
  COMMERCIAL_REGISTRATION: "السجل التجاري",
  CHAMBER: "اشتراك الغرفة التجارية",
  MUNICIPALITY: "رخصة البلدية (بلدي)",
  CIVIL_DEFENSE: "شهادة الدفاع المدني",
  IQAMA: "إقامة",
  WORK_PERMIT: "رخصة عمل",
  OTHER: "ترخيص آخر",
};

export type ExpiryStatus = "EXPIRED" | "CRITICAL" | "WARNING" | "UPCOMING" | "OK";

/** Reminder days before expiry. / مواعيد التنبيه قبل الانتهاء. */
export const LICENSE_REMINDER_DAYS = [90, 60, 30, 15, 7, 1] as const;

export function expiryStatus(expiresAt: Date, now: Date): { status: ExpiryStatus; daysLeft: number } {
  const d = daysUntil(expiresAt, now);
  const status: ExpiryStatus = d < 0 ? "EXPIRED" : d <= 15 ? "CRITICAL" : d <= 30 ? "WARNING" : d <= 90 ? "UPCOMING" : "OK";
  return { status, daysLeft: d };
}

export interface TrackedItem {
  readonly id: string;
  readonly type: LicenseType;
  readonly name: string;
  readonly expiresAt: Date;
}

export function licenseReport(items: readonly TrackedItem[], now: Date) {
  const rows = items
    .map((i) => ({ ...i, ...expiryStatus(i.expiresAt, now), labelAr: LICENSE_LABELS_AR[i.type], remindToday: (LICENSE_REMINDER_DAYS as readonly number[]).includes(daysUntil(i.expiresAt, now)) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
  const count = (s: ExpiryStatus) => rows.filter((r) => r.status === s).length;
  return { rows, expired: count("EXPIRED"), critical: count("CRITICAL"), warning: count("WARNING"), upcoming: count("UPCOMING") };
}
