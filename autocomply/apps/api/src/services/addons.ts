import { buildVatReturn } from "@autocomply/compliance-core";
import type { InsightsService } from "./insights.js";
import type { ModulesStore } from "../store/modules-types.js";
import type { Store } from "../store/types.js";

/**
 * Add-on products sold on top of the subscription: consulting hours, a deep financial analysis
 * report, and training courses. Prices are in halalas before VAT; checkout charges VAT on top.
 * الخدمات الإضافية: ساعات استشارة، تقرير تحليل مالي معمّق، ودورات تدريبية. الأسعار قبل الضريبة.
 */
export type AddonProduct = "consulting" | "report" | "course";

export interface CatalogItem { sku: string; product: AddonProduct; nameAr: string; nameEn: string; descriptionAr: string; unitPrice: number; maxQuantity: number }

export const ADDON_CATALOG: readonly CatalogItem[] = [
  {
    sku: "consulting-hour", product: "consulting", nameAr: "ساعة استشارة ضريبية وزكوية", nameEn: "Tax & zakat consulting hour",
    descriptionAr: "جلسة مرئية مع مستشار مختص في الضريبة والزكاة ونظام العمل، مع ملخص مكتوب بعد الجلسة.", unitPrice: 50_000, maxQuantity: 8,
  },
  {
    sku: "financial-report", product: "report", nameAr: "تقرير تحليل مالي معمّق", nameEn: "Deep financial analysis report",
    descriptionAr: "المبيعات والتحصيل شهرياً، أعمار الذمم، تركّز العملاء، إقرار الضريبة للفترة، مؤشر الامتثال، وفرص التوفير. لفترة حتى سنة.", unitPrice: 9_900, maxQuantity: 1,
  },
  {
    sku: "course-einvoicing", product: "course", nameAr: "دورة الفوترة الإلكترونية (المرحلة الثانية)", nameEn: "E-invoicing Phase 2 course",
    descriptionAr: "متطلبات فاتورة، الربط والتكامل، أنواع الفواتير والإشعارات، ومعالجة الرفض. مع شهادة حضور.", unitPrice: 199_900, maxQuantity: 20,
  },
  {
    sku: "course-vat", product: "course", nameAr: "دورة ضريبة القيمة المضافة والإقرارات", nameEn: "VAT and returns course",
    descriptionAr: "نطاق الضريبة، الخاضع والمعفى والصفري، ضريبة المدخلات، تعبئة الإقرار، والغرامات وتجنّبها. مع شهادة حضور.", unitPrice: 199_900, maxQuantity: 20,
  },
  {
    sku: "course-hr", product: "course", nameAr: "دورة نطاقات والتأمينات وحماية الأجور", nameEn: "Nitaqat, GOSI and WPS course",
    descriptionAr: "حساب نسبة التوطين، اشتراكات التأمينات، ملفات حماية الأجور، ومكافأة نهاية الخدمة. مع شهادة حضور.", unitPrice: 199_900, maxQuantity: 20,
  },
];

export const catalogItem = (sku: string) => ADDON_CATALOG.find((i) => i.sku === sku);
/** Amount charged, VAT included (15%). / المبلغ شاملاً الضريبة. */
export const addonTotal = (unitPrice: number, quantity: number) => Math.round(unitPrice * quantity * 1.15);

const DAY = 86_400_000;

/**
 * The paid report: a snapshot computed once at payment, so the customer keeps exactly what they bought.
 * التقرير المدفوع: يُحسب مرة واحدة عند الدفع ويُحفظ كما هو.
 */
export async function buildFinancialReport(store: Store, modules: ModulesStore, insights: InsightsService, tenantId: string, from: Date, to: Date, now: Date) {
  const toExcl = new Date(to.getTime() + DAY);
  const [tenant, months, sales, purchases, invoices, receivables, snap] = await Promise.all([
    store.getTenant(tenantId), store.monthlyTotals(tenantId, from), modules.listSalesLines(tenantId, from, toExcl),
    modules.listPurchases(tenantId, from, toExcl), modules.listInvoicesForExport(tenantId, from, toExcl, 50_000),
    modules.listOpenReceivables(tenantId), insights.snapshot(tenantId, now),
  ]);
  const lastMonth = to.toISOString().slice(0, 7);
  const monthly = months.filter((m) => m.month <= lastMonth);
  const totals = monthly.reduce((t, m) => ({ sales: t.sales + m.sales, vat: t.vat + m.vat, collected: t.collected + m.collected, invoices: t.invoices + m.invoices }), { sales: 0, vat: 0, collected: 0, invoices: 0 });

  const CASH = "عملاء نقديون";
  const byCustomer = new Map<string, number>();
  let billed = 0;
  for (const i of invoices) {
    if (i.status === "REJECTED") continue;
    const sign = i.kind === "credit_note" ? -1 : 1;
    const key = i.customerName ?? CASH;
    byCustomer.set(key, (byCustomer.get(key) ?? 0) + sign * i.totalInclVat);
    billed += sign * i.totalInclVat;
  }
  const topCustomers = [...byCustomer.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([name, amount]) => ({ name, amount, isCash: name === CASH && invoices.some((i) => i.customerName === null), sharePct: billed > 0 ? Math.round((amount / billed) * 1000) / 10 : 0 }));

  const aging = { d0_30: 0, d31_60: 0, d61_90: 0, d90plus: 0 };
  for (const r of receivables) {
    const due = r.totalInclVat - r.amountPaid;
    if (due <= 0) continue;
    const age = Math.floor((now.getTime() - r.issuedAt.getTime()) / DAY);
    if (age <= 30) aging.d0_30 += due; else if (age <= 60) aging.d31_60 += due; else if (age <= 90) aging.d61_90 += due; else aging.d90plus += due;
  }
  const outstanding = aging.d0_30 + aging.d31_60 + aging.d61_90 + aging.d90plus;
  const days = Math.max(1, Math.round((toExcl.getTime() - from.getTime()) / DAY));
  const grossSales = totals.sales + totals.vat;
  // Days sales outstanding over the period. / متوسط أيام التحصيل.
  const dso = grossSales > 0 ? Math.round((outstanding / grossSales) * days) : null;

  const alerts = await insights.alerts(tenantId, now, snap);
  const extra = await insights.insights(tenantId, now);
  return {
    generatedAt: now.toISOString(),
    period: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), days },
    company: tenant ? { name: tenant.legalNameAr, vatNumber: tenant.vatNumber } : null,
    totals: { ...totals, grossSales, collectionRatePct: grossSales > 0 ? Math.round((totals.collected / grossSales) * 1000) / 10 : null },
    monthly,
    vatReturn: buildVatReturn(sales, purchases),
    receivables: { outstanding, aging, dsoDays: dso },
    topCustomers,
    health: insights.health(snap, alerts, now),
    alerts: alerts.map((a) => ({ severity: a.severity, titleAr: a.titleAr })),
    savings: extra.savings,
    predictions: extra.predictions.map((p) => ({ code: p.code, severity: p.severity, messageAr: p.messageAr })),
  };
}
export type FinancialReport = Awaited<ReturnType<typeof buildFinancialReport>>;
