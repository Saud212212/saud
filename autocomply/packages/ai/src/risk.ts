import {
  BAND_LABELS_AR, BAND_ORDER, nitaqatStatus, toSarString, type BandThresholds, type NitaqatBand, type NitaqatWorker,
} from "@autocomply/compliance-core";

/**
 * Forward-looking risk predictions and legal savings opportunities, computed from the tenant's own
 * data (no black box: every item says which rule produced it).
 * التنبؤ بالمخاطر وفرص التوفير النظامية، محسوبة من بيانات المنشأة وبقواعد واضحة.
 */
export interface RiskPrediction {
  readonly code: string;
  readonly severity: "HIGH" | "MEDIUM" | "LOW";
  /** Days until the risk materialises (0 = now). */
  readonly inDays: number;
  readonly messageAr: string;
}

const DAY = 86_400_000;

/**
 * Walk scheduled departures (contract ends, terminations) in date order and find the first one
 * that pushes the establishment into a lower Nitaqat band.
 * تتبّع المغادرات المجدولة لمعرفة متى ينخفض النطاق.
 */
export function predictNitaqatDowngrade(
  workers: readonly (NitaqatWorker & { leavesAt?: Date | null })[],
  thresholds: BandThresholds | null,
  now: Date,
  horizonDays = 180,
): RiskPrediction | null {
  if (!thresholds) return null;
  const current = nitaqatStatus(workers, thresholds).band;
  if (!current) return null;
  const departures = workers
    .filter((w) => w.active && w.leavesAt && w.leavesAt.getTime() > now.getTime() && w.leavesAt.getTime() - now.getTime() <= horizonDays * DAY)
    .sort((a, b) => a.leavesAt!.getTime() - b.leavesAt!.getTime());
  const gone = new Set<string>();
  for (const d of departures) {
    gone.add(d.id);
    const band = nitaqatStatus(workers.map((w) => (gone.has(w.id) ? { ...w, active: false } : w)), thresholds).band as NitaqatBand;
    if (BAND_ORDER.indexOf(band) < BAND_ORDER.indexOf(current)) {
      const inDays = Math.ceil((d.leavesAt!.getTime() - now.getTime()) / DAY);
      return {
        code: "NITAQAT_DOWNGRADE",
        severity: band === "RED" ? "HIGH" : "MEDIUM",
        inDays,
        messageAr: `ستنخفض المنشأة من النطاق ${BAND_LABELS_AR[current]} إلى ${BAND_LABELS_AR[band]} خلال ${inDays} يوم بسبب مغادرات مجدولة، ما لم يتم التوظيف.`,
      };
    }
  }
  return null;
}

export interface SavingsInput {
  /** Input VAT on purchases from suppliers without a valid tax invoice (halalas). */
  readonly nonDeductibleInputVat: number;
  /** WHT already withheld at the full rate to residents of treaty countries (halalas). */
  readonly whtPaidWithoutTreaty: readonly { country: string; amount: number; tax: number }[];
  readonly treatyCountries: ReadonlySet<string>;
  /** VAT due and days to the deadline. Late payment costs 5% of the unpaid tax per month. */
  readonly vatDue: number;
  readonly vatDaysLeft: number;
  readonly halfCountSaudis: number;
}

export interface SavingOpportunity {
  readonly code: string;
  /** Estimated amount at stake (halalas), or null when it cannot be quantified. */
  readonly amount: number | null;
  readonly messageAr: string;
}

export function savingsOpportunities(i: SavingsInput): SavingOpportunity[] {
  const out: SavingOpportunity[] = [];
  if (i.nonDeductibleInputVat > 0) {
    out.push({ code: "RECOVER_INPUT_VAT", amount: i.nonDeductibleInputVat, messageAr: `يمكن استرداد ${toSarString(i.nonDeductibleInputVat)} ريال من ضريبة المدخلات بطلب فواتير ضريبية صحيحة من الموردين أو التعامل مع موردين مسجلين.` });
  }
  const treaty = i.whtPaidWithoutTreaty.filter((w) => i.treatyCountries.has(w.country));
  if (treaty.length) {
    const tax = treaty.reduce((s, w) => s + w.tax, 0);
    out.push({ code: "WHT_TREATY_RELIEF", amount: null, messageAr: `دفعتم ضريبة استقطاع ${toSarString(tax)} ريال بالنسبة الكاملة لمستفيدين من دول لها اتفاقية ازدواج ضريبي مع المملكة. بشهادة إقامة ضريبية ونموذج المطالبة قد تنخفض النسبة؛ راجع شروط الاتفاقية.` });
  }
  if (i.vatDue > 0 && i.vatDaysLeft >= 0 && i.vatDaysLeft <= 7) {
    out.push({ code: "AVOID_LATE_PAYMENT", amount: Math.round(i.vatDue * 0.05), messageAr: `السداد في الموعد يتجنب غرامة تأخير ${toSarString(Math.round(i.vatDue * 0.05))} ريال (5٪ عن كل شهر تأخير).` });
  }
  if (i.halfCountSaudis > 0) {
    out.push({ code: "NITAQAT_WAGE_UPLIFT", amount: null, messageAr: `${i.halfCountSaudis} موظف سعودي يُحتسب نصف موظف في نطاقات. رفع أجرهم المسجّل إلى 4,000 ريال أرخص غالباً من توظيف جديد.` });
  }
  return out;
}
