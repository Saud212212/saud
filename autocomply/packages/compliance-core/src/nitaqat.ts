/**
 * Nitaqat (Saudization) engine. The weighting rules are general MHRSD rules; the band thresholds
 * depend on the establishment's economic activity and size and change over time, so they are
 * configuration taken from the establishment's Qiwa page, never hard-coded here.
 * محرك نطاقات: قواعد الاحتساب عامة، أما حدود النطاقات فتختلف حسب النشاط والحجم وتؤخذ من منصة قوى.
 */
export type NitaqatBand = "RED" | "LOW_GREEN" | "MID_GREEN" | "HIGH_GREEN" | "PLATINUM";

export const BAND_ORDER: readonly NitaqatBand[] = ["RED", "LOW_GREEN", "MID_GREEN", "HIGH_GREEN", "PLATINUM"];

export const BAND_LABELS_AR: Readonly<Record<NitaqatBand, string>> = {
  RED: "أحمر",
  LOW_GREEN: "أخضر منخفض",
  MID_GREEN: "أخضر متوسط",
  HIGH_GREEN: "أخضر مرتفع",
  PLATINUM: "بلاتيني",
};

export interface NitaqatWorker {
  readonly id: string;
  /** Saudi or GCC national (GCC nationals count as Saudi). / سعودي أو خليجي. */
  readonly national: boolean;
  /** Monthly wage registered with GOSI (halalas). / الأجر المسجّل في التأمينات. */
  readonly gosiWage: number;
  readonly disabled?: boolean;
  /** Part-time and similar weights; default 1. / الوزن الافتراضي 1. */
  readonly fte?: number;
  readonly active: boolean;
}

/** Wage thresholds (halalas): ≥ SAR 4,000 = 1 worker, SAR 3,000–3,999 = ½, below = 0. */
export const FULL_COUNT_WAGE = 4_000 * 100;
export const HALF_COUNT_WAGE = 3_000 * 100;
/** A disabled Saudi counts as 4 while disabled staff stay ≤ 10% of Saudi staff. */
export const DISABLED_WEIGHT = 4;
export const DISABLED_CAP_SHARE = 0.1;

export function nationalWeight(w: NitaqatWorker): number {
  if (!w.national || !w.active) return 0;
  const wageWeight = w.gosiWage >= FULL_COUNT_WAGE ? 1 : w.gosiWage >= HALF_COUNT_WAGE ? 0.5 : 0;
  return wageWeight * (w.fte ?? 1);
}

export interface SaudizationResult {
  readonly totalWorkers: number;
  readonly expatWorkers: number;
  readonly nationalHeadcount: number;
  /** Weighted Saudi count. / عدد السعوديين المرجّح. */
  readonly weightedNationals: number;
  /** 0–100 with 2 decimals. / نسبة التوطين. */
  readonly ratePct: number;
  readonly notCounted: readonly { id: string; reason: "WAGE_BELOW_3000" | "HALF_COUNT_WAGE_3000_3999" }[];
}

export function computeSaudization(workers: readonly NitaqatWorker[]): SaudizationResult {
  const active = workers.filter((w) => w.active);
  const nationals = active.filter((w) => w.national);
  const expats = active.length - nationals.length;
  const disabledCount = nationals.filter((w) => w.disabled && nationalWeight(w) > 0).length;
  const disabledBonusAllowed = nationals.length > 0 && disabledCount / nationals.length <= DISABLED_CAP_SHARE;
  let weighted = 0;
  const notCounted: { id: string; reason: "WAGE_BELOW_3000" | "HALF_COUNT_WAGE_3000_3999" }[] = [];
  for (const w of nationals) {
    const base = nationalWeight(w);
    if (w.gosiWage < HALF_COUNT_WAGE) notCounted.push({ id: w.id, reason: "WAGE_BELOW_3000" });
    else if (w.gosiWage < FULL_COUNT_WAGE) notCounted.push({ id: w.id, reason: "HALF_COUNT_WAGE_3000_3999" });
    weighted += w.disabled && disabledBonusAllowed ? base * DISABLED_WEIGHT : base;
  }
  const denominator = weighted + expats;
  const rate = denominator === 0 ? 0 : (weighted / denominator) * 100;
  return {
    totalWorkers: active.length,
    expatWorkers: expats,
    nationalHeadcount: nationals.length,
    weightedNationals: weighted,
    ratePct: Math.round(rate * 100) / 100,
    notCounted,
  };
}

/**
 * Minimum Saudization % for each band above red, as shown in Qiwa for this establishment.
 * Either fixed numbers, or the Evolved Nitaqat form `a × ln(workers) + b` per band.
 * الحد الأدنى لكل نطاق كما يظهر في قوى: أرقام ثابتة أو معادلة لوغاريتمية حسب الحجم.
 */
export type BandThreshold = number | { readonly a: number; readonly b: number };
export type BandThresholds = Readonly<Record<Exclude<NitaqatBand, "RED">, BandThreshold>>;

export function thresholdFor(t: BandThreshold, workers: number): number {
  if (typeof t === "number") return t;
  return Math.max(0, t.a * Math.log(Math.max(1, workers)) + t.b);
}

export function classifyBand(ratePct: number, workers: number, thresholds: BandThresholds): NitaqatBand {
  let band: NitaqatBand = "RED";
  for (const b of BAND_ORDER.slice(1) as Exclude<NitaqatBand, "RED">[]) {
    if (ratePct >= thresholdFor(thresholds[b], workers)) band = b;
  }
  return band;
}

export interface NitaqatStatus extends SaudizationResult {
  readonly band: NitaqatBand | null;
  readonly nextBand: NitaqatBand | null;
  /** Full-count Saudis to hire (holding expats constant) to reach the next band. */
  readonly saudisNeededForNextBand: number | null;
  /** Saudis that can leave before dropping a band (holding expats constant). */
  readonly bufferBeforeDowngrade: number | null;
  /** Rate is within 2 points of the current band's floor. / النسبة قريبة من الحد الأدنى. */
  readonly nearThreshold: boolean;
}

function saudisToReach(targetPct: number, weighted: number, expats: number): number {
  if (targetPct >= 100) return Number.POSITIVE_INFINITY;
  // (w + x) / (w + x + e) >= t  →  x >= t·e/(1−t) − w
  const t = targetPct / 100;
  return Math.max(0, Math.ceil((t * expats) / (1 - t) - weighted - 1e-9));
}

export function nitaqatStatus(workers: readonly NitaqatWorker[], thresholds: BandThresholds | null): NitaqatStatus {
  const r = computeSaudization(workers);
  if (!thresholds) return { ...r, band: null, nextBand: null, saudisNeededForNextBand: null, bufferBeforeDowngrade: null, nearThreshold: false };
  const n = Math.max(1, r.totalWorkers);
  const band = classifyBand(r.ratePct, n, thresholds);
  const idx = BAND_ORDER.indexOf(band);
  const next = idx < BAND_ORDER.length - 1 ? BAND_ORDER[idx + 1]! : null;
  const needed = next ? saudisToReach(thresholdFor(thresholds[next as Exclude<NitaqatBand, "RED">], n), r.weightedNationals, r.expatWorkers) : null;
  let buffer: number | null = null;
  let near = false;
  if (band !== "RED") {
    const floor = thresholdFor(thresholds[band as Exclude<NitaqatBand, "RED">], n);
    near = r.ratePct - floor < 2;
    let k = 0;
    while (k < r.weightedNationals) {
      const w = r.weightedNationals - (k + 1);
      const rate = w + r.expatWorkers === 0 ? 0 : (w / (w + r.expatWorkers)) * 100;
      if (rate < floor) break;
      k++;
    }
    buffer = k;
  }
  return { ...r, band, nextBand: next, saudisNeededForNextBand: Number.isFinite(needed ?? 0) ? needed : null, bufferBeforeDowngrade: buffer, nearThreshold: near };
}

/**
 * Simulate hires/departures before acting. / محاكاة أثر التوظيف أو الاستقالة قبل التنفيذ.
 */
export interface NitaqatChange {
  readonly hire?: readonly Omit<NitaqatWorker, "id" | "active">[];
  readonly removeIds?: readonly string[];
}

export function simulateNitaqat(workers: readonly NitaqatWorker[], change: NitaqatChange, thresholds: BandThresholds | null) {
  const remove = new Set(change.removeIds ?? []);
  const after: NitaqatWorker[] = [
    ...workers.map((w) => (remove.has(w.id) ? { ...w, active: false } : w)),
    ...(change.hire ?? []).map((h, i) => ({ ...h, id: `sim-${i}`, active: true })),
  ];
  const before = nitaqatStatus(workers, thresholds);
  const result = nitaqatStatus(after, thresholds);
  return { before, after: result, bandChanged: before.band !== result.band };
}

/**
 * Cheapest moves first: Saudis paid SAR 3,000–3,999 counted as half become full at SAR 4,000.
 * أرخص الحلول أولاً: رفع أجر المسجلين بين 3000 و3999 إلى 4000 يحتسبهم موظفاً كاملاً.
 */
export function saudizationRecommendations(workers: readonly NitaqatWorker[], status: NitaqatStatus) {
  const recs: { code: string; messageAr: string; employeeIds?: string[] }[] = [];
  const half = workers.filter((w) => w.active && w.national && w.gosiWage >= HALF_COUNT_WAGE && w.gosiWage < FULL_COUNT_WAGE).map((w) => w.id);
  if (half.length) recs.push({ code: "RAISE_HALF_COUNT_WAGES", messageAr: `رفع الأجر المسجّل لـ ${half.length} موظف سعودي إلى 4,000 ريال يجعل كل واحد منهم يُحتسب موظفاً كاملاً بدلاً من نصف.`, employeeIds: half });
  const zero = workers.filter((w) => w.active && w.national && w.gosiWage < HALF_COUNT_WAGE).map((w) => w.id);
  if (zero.length) recs.push({ code: "ZERO_COUNT_WAGES", messageAr: `${zero.length} موظف سعودي لا يُحتسب لأن أجره المسجّل أقل من 3,000 ريال.`, employeeIds: zero });
  if (status.saudisNeededForNextBand && status.nextBand) {
    recs.push({ code: "HIRE_FOR_NEXT_BAND", messageAr: `توظيف ${status.saudisNeededForNextBand} سعودي بأجر 4,000 ريال أو أكثر ينقلكم إلى النطاق ${BAND_LABELS_AR[status.nextBand]}.` });
  }
  if (status.band === "RED") recs.push({ code: "RED_BAND", messageAr: "المنشأة في النطاق الأحمر: تتوقف خدمات مثل التأشيرات ونقل الخدمات حتى تتحسن النسبة." });
  if (status.nearThreshold) recs.push({ code: "NEAR_THRESHOLD", messageAr: "النسبة قريبة من الحد الأدنى للنطاق الحالي؛ أي استقالة لسعودي قد تخفض النطاق." });
  return recs;
}
