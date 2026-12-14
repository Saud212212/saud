import { applyRateBp, fromSar, halalas, type Halalas } from "./money.js";

/**
 * GOSI contribution engine. Rates are data, not code: they change by regulation
 * (e.g. the Social Insurance Law effective 2024-07-03 phases annuity rates up for new entrants).
 * Always verify the active table against gosi.gov.sa before filing.
 * محرك اشتراكات التأمينات الاجتماعية. النسب بيانات قابلة للتحديث وليست ثابتة في الكود.
 */

export type Nationality = "SAUDI" | "NON_SAUDI";

/** Contribution rates in basis points. / النسب بنقاط الأساس. */
export interface GosiRateTable {
  readonly id: string;
  readonly annuitiesEmployerBp: number;
  readonly annuitiesEmployeeBp: number;
  readonly sanedEmployerBp: number;
  readonly sanedEmployeeBp: number;
  readonly occupationalHazardsBp: number;
  /** Max contributory wage per month (SAR 45,000). / الحد الأعلى للأجر الخاضع. */
  readonly maxWage: Halalas;
  /** Min contributory wage per month for Saudis (SAR 1,500). / الحد الأدنى للأجر الخاضع. */
  readonly minWageSaudi: Halalas;
}

/**
 * Legacy (pre 2024-07-03 registrants) table: Saudi 9% + 9% annuities, 0.75% + 0.75% SANED,
 * 2% occupational hazards (employer). Non-Saudi: 2% occupational hazards only.
 * الجدول للمسجلين قبل 3 يوليو 2024.
 */
export const GOSI_LEGACY_RATES: GosiRateTable = {
  id: "legacy",
  annuitiesEmployerBp: 900,
  annuitiesEmployeeBp: 900,
  sanedEmployerBp: 75,
  sanedEmployeeBp: 75,
  occupationalHazardsBp: 200,
  maxWage: fromSar(45_000),
  minWageSaudi: fromSar(1_500),
};

/** Start of the new Social Insurance Law (Royal Decree M/273). / بداية نظام التأمينات الجديد. */
export const NEW_SOCIAL_INSURANCE_LAW_DATE = new Date(Date.UTC(2024, 6, 3));

/**
 * Annuity rate (each side) for Saudis under the new law, by date: 9% until the first step, then
 * +0.5 percentage point every July (GOSI announced the first step from 1 July 2025) up to 11%.
 * نسبة المعاشات للمسجلين الجدد: 9٪ ثم زيادة 0.5٪ كل يوليو حتى 11٪ (يوليو 2028).
 */
export function newLawAnnuityRateBp(onDate: Date): number {
  const y = onDate.getUTCFullYear();
  const stepsThisYear = onDate.getUTCMonth() >= 6 ? y - 2024 : y - 2025; // July 2025 = step 1
  const steps = Math.max(0, Math.min(4, stepsThisYear));
  return 900 + steps * 50;
}

/**
 * Rate table for one employee on a date. Saudis first registered on/after 3 July 2024 with no prior
 * contribution period fall under the new law; everyone else stays on the legacy table.
 * اختيار جدول النسب حسب تاريخ أول تسجيل في التأمينات.
 */
export function gosiRateTableFor(e: { nationality: Nationality; firstRegisteredAt?: Date | null; hadPriorContribution?: boolean }, onDate: Date): GosiRateTable {
  const newLaw = e.nationality === "SAUDI" && !e.hadPriorContribution && !!e.firstRegisteredAt && e.firstRegisteredAt >= NEW_SOCIAL_INSURANCE_LAW_DATE;
  if (!newLaw) return GOSI_LEGACY_RATES;
  const bp = newLawAnnuityRateBp(onDate);
  return { ...GOSI_LEGACY_RATES, id: `new-law-${bp}`, annuitiesEmployerBp: bp, annuitiesEmployeeBp: bp };
}

export interface GosiEmployeeInput {
  readonly nationality: Nationality;
  /** Monthly basic wage in halalas. / الأجر الأساسي الشهري. */
  readonly basicWage: Halalas;
  /** Monthly housing allowance in halalas (part of contributory wage). / بدل السكن. */
  readonly housingAllowance: Halalas;
}

export interface GosiContribution {
  readonly contributoryWage: Halalas;
  readonly employerAnnuities: Halalas;
  readonly employeeAnnuities: Halalas;
  readonly employerSaned: Halalas;
  readonly employeeSaned: Halalas;
  readonly occupationalHazards: Halalas;
  readonly employerTotal: Halalas;
  readonly employeeTotal: Halalas;
  readonly rateTableId: string;
}

/**
 * Compute the monthly GOSI contribution for one employee.
 * حساب الاشتراك الشهري لموظف واحد.
 */
export function computeGosi(input: GosiEmployeeInput, table: GosiRateTable = GOSI_LEGACY_RATES): GosiContribution {
  if (input.basicWage < 0 || input.housingAllowance < 0) throw new RangeError("wages must be >= 0");
  let wage = Math.min(input.basicWage + input.housingAllowance, table.maxWage);
  if (input.nationality === "SAUDI") wage = Math.max(wage, table.minWageSaudi);
  const contributoryWage = halalas(wage);
  const saudi = input.nationality === "SAUDI";
  const zero = halalas(0);
  const employerAnnuities = saudi ? applyRateBp(wage, table.annuitiesEmployerBp) : zero;
  const employeeAnnuities = saudi ? applyRateBp(wage, table.annuitiesEmployeeBp) : zero;
  const employerSaned = saudi ? applyRateBp(wage, table.sanedEmployerBp) : zero;
  const employeeSaned = saudi ? applyRateBp(wage, table.sanedEmployeeBp) : zero;
  const occupationalHazards = applyRateBp(wage, table.occupationalHazardsBp);
  return {
    contributoryWage,
    employerAnnuities,
    employeeAnnuities,
    employerSaned,
    employeeSaned,
    occupationalHazards,
    employerTotal: halalas(employerAnnuities + employerSaned + occupationalHazards),
    employeeTotal: halalas(employeeAnnuities + employeeSaned),
    rateTableId: table.id,
  };
}
