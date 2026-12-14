import { isSubscriptionActive } from "@autocomply/auth";
import {
  ageReceivables, BAND_LABELS_AR, halalas, buildVatReturn, computeGosi, daysUntil, gosiRateTableFor, gosiWageMismatches, LICENSE_LABELS_AR,
  licenseReport, nitaqatStatus, projectCashFlow, salaryDaysLate, salaryDueDate, shouldRemind, toSarString, vatDeadline, zakatDeadline,
  type CashItem, type NitaqatWorker, type TrackedItem,
} from "@autocomply/compliance-core";
import { predictNitaqatDowngrade, reviewInvoices, savingsOpportunities, type Finding, type RiskPrediction } from "@autocomply/ai";
import type { EmployeeRecord, ModulesStore, SettingsRecord } from "../store/modules-types.js";
import type { Store } from "../store/types.js";

/**
 * Cross-module view of a tenant: alerts, compliance health score, risk predictions and savings.
 * Everything is derived from stored data by the deterministic engines; nothing is guessed.
 * رؤية شاملة للمنشأة: التنبيهات ومؤشر الامتثال والتنبؤات وفرص التوفير، محسوبة من البيانات.
 */
export interface Alert {
  code: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  titleAr: string;
  dueDate: string | null;
  daysLeft: number | null;
  link: string;
  /** True on reminder days (15/7/3/1 for filings; 90/60/30/15/7/1 for licences). */
  remindToday: boolean;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const addMonths = (d: Date, n: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
const period = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/** National for Nitaqat purposes: Saudi or GCC national. / سعودي أو خليجي. */
export function toNitaqatWorker(e: EmployeeRecord, now: Date): NitaqatWorker & { leavesAt: Date | null } {
  const leaves = [e.terminatedAt, e.contractEndDate].filter((d): d is Date => !!d && d > now).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  return {
    id: e.id, national: e.nationality === "SAUDI" || e.gccNational, gosiWage: e.gosiRegisteredWage ?? e.basicWage + e.housingAllowance,
    disabled: e.disabled, fte: e.ftePct / 100, active: !e.terminatedAt || e.terminatedAt > now, leavesAt: leaves,
  };
}

/** GOSI is paid by the 15th of the following month. / تُسدَّد اشتراكات التأمينات خلال 15 يوماً من الشهر التالي. */
export const GOSI_DUE_DAY = 15;

export class InsightsService {
  constructor(private readonly store: Store, private readonly modules: ModulesStore) {}

  vatPeriod(now: Date, s: SettingsRecord, which: "current" | "previous" = "current") {
    const cur = vatDeadline(now, s.vatFrequency);
    if (which === "current") return cur;
    return vatDeadline(new Date(cur.periodStart.getTime() - 86_400_000), s.vatFrequency);
  }

  async snapshot(tenantId: string, now: Date) {
    const [settings, employees, licenses, sub, egs, stats, receivables, runs] = await Promise.all([
      this.modules.getSettings(tenantId), this.modules.listEmployees(tenantId, true), this.modules.listLicenses(tenantId),
      this.store.getSubscription(tenantId), this.store.getActiveEgs(tenantId), this.store.dashboard(tenantId, monthStart(now)),
      this.modules.listOpenReceivables(tenantId), this.modules.listPayrollRuns(tenantId),
    ]);
    const vat = this.vatPeriod(now, settings);
    const [sales, purchases, reviewed] = await Promise.all([
      this.modules.listSalesLines(tenantId, vat.periodStart, new Date(vat.periodEnd.getTime() + 86_400_000)),
      this.modules.listPurchases(tenantId, vat.periodStart, new Date(vat.periodEnd.getTime() + 86_400_000)),
      this.modules.listInvoicesForReview(tenantId, new Date(now.getTime() - 90 * 86_400_000)),
    ]);
    const vatReturn = buildVatReturn(sales, purchases);
    const workers = employees.map((e) => toNitaqatWorker(e, now));
    const nitaqat = nitaqatStatus(workers, settings.nitaqatThresholds);
    const findings = reviewInvoices(reviewed, now);
    const active = employees.filter((e) => !e.terminatedAt || e.terminatedAt > now);
    return { settings, employees, active, licenses, sub, egs, stats, receivables, runs, vat, vatReturn, workers, nitaqat, findings };
  }

  async alerts(tenantId: string, now: Date, snap?: Awaited<ReturnType<InsightsService["snapshot"]>>): Promise<Alert[]> {
    const s = snap ?? (await this.snapshot(tenantId, now));
    const out: Alert[] = [];
    const deadline = (code: string, titleAr: string, due: Date, link: string, severityIfClose: Alert["severity"] = "HIGH") => {
      const daysLeft = daysUntil(due, now);
      if (daysLeft > 30) return;
      out.push({ code, titleAr, dueDate: iso(due), daysLeft, link, remindToday: shouldRemind({ kind: "VAT_RETURN", periodStart: due, periodEnd: due, dueDate: due }, now), severity: daysLeft <= 3 ? severityIfClose : daysLeft <= 7 ? "MEDIUM" : "LOW" });
    };
    deadline("VAT_RETURN_DUE", `إقرار ضريبة القيمة المضافة للفترة ${iso(s.vat.periodStart)} – ${iso(s.vat.periodEnd)} (الصافي المستحق ${toSarString(s.vatReturn.netVatDue)} ريال)`, s.vat.dueDate, "/tax");
    const fyEnd = new Date(Date.UTC(now.getUTCFullYear() - (now.getUTCMonth() < 4 ? 1 : 0), 11, 31));
    deadline("ZAKAT_RETURN_DUE", "الإقرار الزكوي السنوي", zakatDeadline(fyEnd).dueDate, "/tax");
    if (s.active.length) deadline("GOSI_PAYMENT_DUE", `سداد اشتراكات التأمينات لشهر ${period(addMonths(now, -1))}`, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), GOSI_DUE_DAY)), "/hr");
    const whtPrev = await this.modules.listWhtPayments(tenantId, addMonths(now, -1), monthStart(now));
    if (whtPrev.length) deadline("WHT_DUE", `سداد ضريبة الاستقطاع عن ${whtPrev.length} دفعة لغير مقيمين`, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 10)), "/tax");

    // Licences, iqamas and work permits. / التراخيص والإقامات ورخص العمل.
    const tracked: TrackedItem[] = [
      ...s.licenses.map((l) => ({ id: l.id, type: l.type, name: l.name, expiresAt: l.expiresAt })),
      ...s.active.flatMap((e) => [
        ...(e.iqamaExpiry ? [{ id: `iqama:${e.id}`, type: "IQAMA" as const, name: e.fullName, expiresAt: e.iqamaExpiry }] : []),
        ...(e.workPermitExpiry ? [{ id: `wp:${e.id}`, type: "WORK_PERMIT" as const, name: e.fullName, expiresAt: e.workPermitExpiry }] : []),
      ]),
    ];
    for (const r of licenseReport(tracked, now).rows) {
      if (r.status === "OK") continue;
      out.push({
        code: r.status === "EXPIRED" ? "LICENSE_EXPIRED" : "LICENSE_EXPIRING", severity: r.status === "EXPIRED" || r.status === "CRITICAL" ? "HIGH" : r.status === "WARNING" ? "MEDIUM" : "LOW",
        titleAr: `${LICENSE_LABELS_AR[r.type]}: ${r.name} ${r.status === "EXPIRED" ? "منتهية" : `تنتهي خلال ${r.daysLeft} يوم`}`, dueDate: iso(r.expiresAt), daysLeft: r.daysLeft,
        link: r.type === "IQAMA" || r.type === "WORK_PERMIT" ? "/hr" : "/licenses", remindToday: r.remindToday,
      });
    }

    // E-invoicing. / الفوترة الإلكترونية.
    for (const f of s.findings.filter((f: Finding) => f.code === "UNREPORTED_OVER_20H" || f.code === "REJECTED_BY_ZATCA")) {
      out.push({ code: f.code, severity: "HIGH", titleAr: f.messageAr, dueDate: null, daysLeft: null, link: "/invoices", remindToday: true });
    }
    if (!s.egs) out.push({ code: "EGS_NOT_ONBOARDED", severity: "HIGH", titleAr: "وحدة الفوترة غير مسجلة لدى الهيئة بعد", dueDate: null, daysLeft: null, link: "/settings", remindToday: true });
    else if (s.egs.status === "COMPLIANCE") out.push({ code: "EGS_NOT_ACTIVE", severity: "MEDIUM", titleAr: "وحدة الفوترة في مرحلة الامتثال؛ أكمل التفعيل للإنتاج", dueDate: null, daysLeft: null, link: "/settings", remindToday: false });

    // Nitaqat. / نطاقات.
    if (s.nitaqat.band === "RED") out.push({ code: "NITAQAT_RED", severity: "HIGH", titleAr: "المنشأة في النطاق الأحمر", dueDate: null, daysLeft: null, link: "/hr", remindToday: true });
    else if (s.nitaqat.nearThreshold) out.push({ code: "NITAQAT_NEAR_THRESHOLD", severity: "MEDIUM", titleAr: `نسبة التوطين ${s.nitaqat.ratePct}٪ قريبة من الحد الأدنى لنطاق ${BAND_LABELS_AR[s.nitaqat.band!]}`, dueDate: null, daysLeft: null, link: "/hr", remindToday: false });
    const downgrade = predictNitaqatDowngrade(s.workers, s.settings.nitaqatThresholds, now);
    if (downgrade) out.push({ code: downgrade.code, severity: downgrade.severity, titleAr: downgrade.messageAr, dueDate: iso(new Date(now.getTime() + downgrade.inDays * 86_400_000)), daysLeft: downgrade.inDays, link: "/hr", remindToday: false });

    // WPS: last month's salaries. / حماية الأجور.
    if (s.active.length) {
      const prev = period(addMonths(now, -1));
      const run = s.runs.find((r) => r.period === prev);
      const late = salaryDaysLate(prev, run?.status === "PAID" ? run.paidAt : null, now, s.settings.salaryDueDay);
      if (late > 0) out.push({ code: "SALARY_LATE", severity: late > 7 ? "HIGH" : "MEDIUM", titleAr: `رواتب شهر ${prev} متأخرة ${late} يوم`, dueDate: iso(salaryDueDate(prev, s.settings.salaryDueDay)), daysLeft: -late, link: "/hr", remindToday: true });
    }

    // Cash. / النقد.
    const cash = this.cashflow(s, now);
    if (cash.lowBalanceWeek) out.push({ code: "LOW_CASH", severity: "MEDIUM", titleAr: `الرصيد المتوقع يصبح سالباً في أسبوع ${iso(cash.lowBalanceWeek)}`, dueDate: iso(cash.lowBalanceWeek), daysLeft: daysUntil(cash.lowBalanceWeek, now), link: "/banking", remindToday: false });

    const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    return out.sort((a, b) => rank[a.severity] - rank[b.severity] || (a.daysLeft ?? 999) - (b.daysLeft ?? 999));
  }

  cashflow(s: Awaited<ReturnType<InsightsService["snapshot"]>>, now: Date) {
    const items: CashItem[] = s.receivables.map((r) => ({ date: new Date(r.issuedAt.getTime() + 30 * 86_400_000), amount: r.totalInclVat - r.amountPaid, kind: "RECEIVABLE" as const, label: r.number }));
    const payroll = s.active.reduce((sum, e) => sum + e.basicWage + e.housingAllowance + e.otherAllowances, 0);
    const g = this.gosiTotals(s.active, now);
    const gosi = g.employerTotal + g.employeeTotal;
    for (let m = 0; m < 2; m++) {
      const base = addMonths(now, m);
      if (payroll) items.push({ date: new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 27)), amount: -payroll, kind: "PAYROLL", label: "الرواتب" });
      if (gosi) items.push({ date: new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), GOSI_DUE_DAY)), amount: -gosi, kind: "GOSI", label: "التأمينات" });
    }
    if (s.vatReturn.netVatDue > 0) items.push({ date: s.vat.dueDate, amount: -s.vatReturn.netVatDue, kind: "VAT", label: "ضريبة القيمة المضافة" });
    const p = projectCashFlow(s.settings.bankOpeningBalance, items.filter((i) => i.date >= new Date(now.getTime() - 365 * 86_400_000)), now, 8);
    return { ...p, ageing: ageReceivables(s.receivables.map((r) => ({ issuedAt: r.issuedAt, outstanding: r.totalInclVat - r.amountPaid })), now), items };
  }

  gosiTotals(active: readonly EmployeeRecord[], now: Date) {
    let employerTotal = 0;
    let employeeTotal = 0;
    const rows = active.map((e) => {
      const c = computeGosi({ nationality: e.nationality, basicWage: halalas(e.basicWage), housingAllowance: halalas(e.housingAllowance) }, gosiRateTableFor({ nationality: e.nationality, firstRegisteredAt: e.gosiFirstRegisteredAt, hadPriorContribution: e.gosiHadPriorContribution }, now));
      employerTotal += c.employerTotal;
      employeeTotal += c.employeeTotal;
      return { employeeId: e.id, fullName: e.fullName, nationality: e.nationality, ...c };
    });
    return { rows, employerTotal, employeeTotal };
  }

  health(s: Awaited<ReturnType<InsightsService["snapshot"]>>, alerts: readonly Alert[], now: Date) {
    const findings: { code: string; points: number; labelAr: string }[] = [];
    const add = (code: string, points: number, labelAr: string) => points > 0 && findings.push({ code, points, labelAr });
    if (!s.egs) add("EGS_NOT_ONBOARDED", 20, "وحدة الفوترة غير مسجلة");
    else if (s.egs.status === "COMPLIANCE") add("EGS_NOT_ACTIVE", 10, "وحدة الفوترة غير مفعلة للإنتاج");
    add("REJECTED_INVOICES", Math.min(20, s.stats.rejected * 10), "فواتير مرفوضة");
    if (alerts.some((a) => a.code === "UNREPORTED_OVER_20H")) add("UNREPORTED_OVER_20H", 15, "فواتير قاربت مهلة الإبلاغ");
    else if (s.stats.pendingRetry > 0) add("PENDING_RETRY", 5, "فواتير بانتظار الإرسال");
    if (!s.sub || !isSubscriptionActive(s.sub, now)) add("SUBSCRIPTION_INACTIVE", 10, "الاشتراك غير فعال");
    if (daysUntil(s.vat.dueDate, now) <= 3) add("VAT_RETURN_DUE_SOON", 5, "موعد الإقرار خلال 3 أيام");
    if (s.nitaqat.band === "RED") add("NITAQAT_RED", 15, "النطاق الأحمر");
    else if (s.nitaqat.nearThreshold) add("NITAQAT_NEAR", 5, "التوطين قريب من الحد");
    const expired = alerts.filter((a) => a.code === "LICENSE_EXPIRED").length;
    add("EXPIRED_LICENSES", Math.min(20, expired * 10), "تراخيص أو إقامات منتهية");
    if (alerts.some((a) => a.code === "SALARY_LATE")) add("SALARY_LATE", 10, "رواتب متأخرة");
    const mism = gosiWageMismatches(s.active.map((e) => ({ employeeId: e.id, paidBasicPlusHousing: e.basicWage + e.housingAllowance, gosiRegisteredWage: e.gosiRegisteredWage })));
    if (mism.length) add("GOSI_WAGE_MISMATCH", 5, "أجور غير مطابقة للتأمينات");
    if (s.findings.some((f) => f.severity === "HIGH" && f.code !== "UNREPORTED_OVER_20H" && f.code !== "REJECTED_BY_ZATCA")) add("INVOICE_ERRORS", 5, "أخطاء في الفواتير");
    return { score: Math.max(0, 100 - findings.reduce((x, f) => x + f.points, 0)), findings };
  }

  async insights(tenantId: string, now: Date) {
    const s = await this.snapshot(tenantId, now);
    const predictions: RiskPrediction[] = [];
    const d = predictNitaqatDowngrade(s.workers, s.settings.nitaqatThresholds, now);
    if (d) predictions.push(d);
    const vatDays = daysUntil(s.vat.dueDate, now);
    if (s.vatReturn.netVatDue > 0) predictions.push({ code: "VAT_PAYABLE", severity: vatDays <= 7 ? "HIGH" : "LOW", inDays: Math.max(0, vatDays), messageAr: `المتوقع سداد ${toSarString(s.vatReturn.netVatDue)} ريال ضريبة قيمة مضافة بنهاية الفترة الحالية (حتى الآن).` });
    const cash = this.cashflow(s, now);
    if (cash.lowBalanceWeek) predictions.push({ code: "LOW_CASH", severity: "MEDIUM", inDays: Math.max(0, daysUntil(cash.lowBalanceWeek, now)), messageAr: `الرصيد البنكي المتوقع يصبح سالباً خلال ${Math.max(0, daysUntil(cash.lowBalanceWeek, now))} يوم.` });
    const whtYear = await this.modules.listWhtPayments(tenantId, new Date(Date.UTC(now.getUTCFullYear(), 0, 1)), now);
    const savings = savingsOpportunities({
      nonDeductibleInputVat: s.vatReturn.nonDeductibleInputVat,
      whtPaidWithoutTreaty: whtYear.filter((w) => w.treatyRateBp === null).map((w) => ({ country: w.country, amount: w.amount, tax: w.tax })),
      treatyCountries: TREATY_COUNTRIES,
      vatDue: s.vatReturn.netVatDue, vatDaysLeft: vatDays,
      halfCountSaudis: s.nitaqat.notCounted.filter((x) => x.reason === "HALF_COUNT_WAGE_3000_3999").length,
    });
    return { anomalies: s.findings, predictions, savings };
  }

  /** Short factual lines about the tenant for the assistant. / حقائق مختصرة للمساعد. */
  async facts(tenantId: string, now: Date): Promise<string[]> {
    const s = await this.snapshot(tenantId, now);
    const lines = [
      `فترة ضريبة القيمة المضافة الحالية ${iso(s.vat.periodStart)} إلى ${iso(s.vat.periodEnd)}، والموعد النهائي ${iso(s.vat.dueDate)} (بعد ${daysUntil(s.vat.dueDate, now)} يوم).`,
      `صافي ضريبة القيمة المضافة المستحقة حتى الآن ${toSarString(s.vatReturn.netVatDue)} ريال (مخرجات ${toSarString(s.vatReturn.totalOutputVat)}، مدخلات ${toSarString(s.vatReturn.totalInputVat)}).`,
      `عدد الموظفين النشطين ${s.active.length}، ونسبة التوطين ${s.nitaqat.ratePct}٪${s.nitaqat.band ? ` (نطاق ${BAND_LABELS_AR[s.nitaqat.band]})` : ""}.`,
      `فواتير مرفوضة: ${s.stats.rejected}، فواتير بانتظار الإرسال: ${s.stats.pendingRetry}.`,
    ];
    if (s.settings.vatFrequency) lines.push(`دورية الإقرار: ${s.settings.vatFrequency === "MONTHLY" ? "شهري" : "ربع سنوي"}.`);
    return lines;
  }
}

/**
 * Countries with a Saudi double-tax treaty in force (subset; verify the current list and the treaty
 * article on the ZATCA site before claiming relief). / دول لها اتفاقيات ازدواج ضريبي (قائمة جزئية).
 */
export const TREATY_COUNTRIES: ReadonlySet<string> = new Set([
  "AE", "AT", "BD", "BY", "CN", "CZ", "ES", "FR", "GB", "GR", "HK", "HU", "IE", "IN", "IT", "JP", "KR", "LU", "MT", "MY", "NL", "PK", "PL", "PT", "RO", "RU", "SG", "TN", "TR", "UA", "UZ", "ZA",
]);
