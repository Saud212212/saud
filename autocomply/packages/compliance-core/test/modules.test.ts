import { describe, expect, it } from "vitest";
import {
  ageReceivables, buildVatReturn, classifyBand, computeGosi, computePayroll, computeSaudization, computeWithholding,
  estimateZakatBase, expiryStatus, fromSar, GENERIC_WPS_CSV, gosiRateTableFor, gosiWageMismatches, isValidSaudiIban,
  licenseReport, monthlyWithholding, newLawAnnuityRateBp, nitaqatStatus, projectCashFlow, salaryDaysLate,
  saudizationRecommendations, simulateNitaqat, simulateVat, type BandThresholds, type NitaqatWorker,
} from "../src/index.js";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const VALID_IBAN = "SA0380000000608010167519";

describe("GOSI new social insurance law", () => {
  it("steps the annuity rate 0.5pp every July from 2025 to 11% in 2028", () => {
    expect(newLawAnnuityRateBp(d("2025-06-30"))).toBe(900);
    expect(newLawAnnuityRateBp(d("2025-07-01"))).toBe(950);
    expect(newLawAnnuityRateBp(d("2026-12-14"))).toBe(1000);
    expect(newLawAnnuityRateBp(d("2028-07-01"))).toBe(1100);
    expect(newLawAnnuityRateBp(d("2031-01-01"))).toBe(1100);
  });
  it("applies the new table only to first-time Saudis registered from 3 July 2024", () => {
    const on = d("2026-12-14");
    expect(gosiRateTableFor({ nationality: "SAUDI", firstRegisteredAt: d("2024-07-03") }, on).annuitiesEmployeeBp).toBe(1000);
    expect(gosiRateTableFor({ nationality: "SAUDI", firstRegisteredAt: d("2024-07-02") }, on).id).toBe("legacy");
    expect(gosiRateTableFor({ nationality: "SAUDI", firstRegisteredAt: d("2025-01-01"), hadPriorContribution: true }, on).id).toBe("legacy");
    expect(gosiRateTableFor({ nationality: "NON_SAUDI", firstRegisteredAt: d("2025-01-01") }, on).id).toBe("legacy");
    const c = computeGosi({ nationality: "SAUDI", basicWage: fromSar(8000), housingAllowance: fromSar(2000) }, gosiRateTableFor({ nationality: "SAUDI", firstRegisteredAt: d("2025-01-01") }, on));
    expect(c.employeeAnnuities).toBe(fromSar(1000)); // 10% of 10,000
  });
});

describe("VAT return draft", () => {
  const sales = [
    { kind: "invoice" as const, category: "S" as const, exemptionReasonCode: null, netAmount: fromSar(10000), vatAmount: fromSar(1500) },
    { kind: "credit_note" as const, category: "S" as const, exemptionReasonCode: null, netAmount: fromSar(1000), vatAmount: fromSar(150) },
    { kind: "invoice" as const, category: "Z" as const, exemptionReasonCode: "VATEX-SA-32", netAmount: fromSar(5000), vatAmount: 0 },
    { kind: "invoice" as const, category: "E" as const, exemptionReasonCode: "VATEX-SA-29", netAmount: fromSar(2000), vatAmount: 0 },
  ];
  const purchases = [
    { type: "DOMESTIC" as const, category: "S" as const, netAmount: fromSar(4000), vatAmount: fromSar(600), deductible: true },
    { type: "DOMESTIC" as const, category: "S" as const, netAmount: fromSar(1000), vatAmount: fromSar(150), deductible: false },
    { type: "IMPORT_REVERSE_CHARGE" as const, category: "S" as const, netAmount: fromSar(2000), vatAmount: fromSar(300), deductible: true },
  ];
  it("places lines in the right boxes and nets output against input VAT", () => {
    const r = buildVatReturn(sales, purchases);
    const box = (n: number) => r.boxes.find((b) => b.box === n)!;
    expect(box(1)).toMatchObject({ amount: fromSar(10000), adjustment: -fromSar(1000), vat: fromSar(1350) });
    expect(box(4).amount).toBe(fromSar(5000));
    expect(box(5).amount).toBe(fromSar(2000));
    expect(box(6).amount).toBe(fromSar(17000));
    expect(box(7).vat).toBe(fromSar(600));
    expect(box(9).vat).toBe(fromSar(300));
    // output 1350 + RCM 300 − input (600 + 300) = 750
    expect(r.netVatDue).toBe(fromSar(750));
    expect(r.nonDeductibleInputVat).toBe(fromSar(150));
  });
  it("refuses corrections above SAR 5,000 and applies carried-forward credit", () => {
    expect(() => buildVatReturn(sales, purchases, { corrections: fromSar(5001) })).toThrow(/voluntary disclosure/);
    expect(buildVatReturn(sales, purchases, { creditCarriedForward: fromSar(100) }).netVatDue).toBe(fromSar(650));
  });
  it("simulates sales growth and unregistered suppliers", () => {
    const s = simulateVat(sales, purchases, { salesChangePct: 10, extraDomesticPurchases: fromSar(1000), registeredSupplierSharePct: 50 });
    expect(s.lostInputVat).toBe(fromSar(75));
    expect(s.difference).toBe(fromSar(135 - 75)); // +10% of net output 1,350, −75 recoverable input
  });
});

describe("withholding tax", () => {
  it("uses statutory rates, related-party uplift and treaty relief", () => {
    const paidAt = d("2026-11-20");
    expect(computeWithholding({ type: "MANAGEMENT_FEES", amount: fromSar(10000), paidAt })).toMatchObject({ rateBp: 2000, tax: fromSar(2000) });
    expect(computeWithholding({ type: "TECHNICAL_CONSULTING", amount: fromSar(10000), paidAt }).tax).toBe(fromSar(500));
    expect(computeWithholding({ type: "TECHNICAL_CONSULTING", amount: fromSar(10000), relatedParty: true, paidAt }).tax).toBe(fromSar(1500));
    expect(computeWithholding({ type: "ROYALTIES", amount: fromSar(10000), treatyRateBp: 1000, paidAt }).tax).toBe(fromSar(1000));
    expect(computeWithholding({ type: "RENT", amount: fromSar(1), paidAt }).dueDate.toISOString().slice(0, 10)).toBe("2026-12-10");
  });
  it("totals a month", () => {
    const m = monthlyWithholding([
      { type: "RENT", amount: fromSar(1000), paidAt: d("2026-11-02") },
      { type: "ROYALTIES", amount: fromSar(1000), paidAt: d("2026-11-30") },
      { type: "ROYALTIES", amount: fromSar(1000), paidAt: d("2026-12-01") },
    ], { year: 2026, month: 11 });
    expect(m.totalTax).toBe(fromSar(200));
    expect(m.rows).toHaveLength(2);
  });
});

describe("zakat base", () => {
  it("floors the base at adjusted net profit", () => {
    const r = estimateZakatBase({ paidUpCapital: fromSar(100000), retainedEarnings: 0, statutoryReserves: 0, provisionsBeginningOfYear: 0, longTermLiabilities: 0, adjustedNetProfit: fromSar(50000), netFixedAssets: fromSar(400000), longTermInvestments: 0, accumulatedLosses: 0 });
    expect(r.flooredAtProfit).toBe(true);
    expect(r.zakatBase).toBe(fromSar(50000));
  });
});

describe("Nitaqat", () => {
  const sa = (id: string, wage: number, extra: Partial<NitaqatWorker> = {}): NitaqatWorker => ({ id, national: true, gosiWage: fromSar(wage), active: true, ...extra });
  const ex = (id: string): NitaqatWorker => ({ id, national: false, gosiWage: fromSar(2000), active: true });
  const thresholds: BandThresholds = { LOW_GREEN: 10, MID_GREEN: 20, HIGH_GREEN: 30, PLATINUM: 40 };

  it("weights by registered wage and caps the disabled bonus at 10%", () => {
    const r = computeSaudization([sa("a", 4000), sa("b", 3500), sa("c", 2500), ex("x"), ex("y")]);
    expect(r.weightedNationals).toBe(1.5);
    expect(r.ratePct).toBeCloseTo(42.86, 2);
    expect(r.notCounted.map((n) => n.reason)).toEqual(["HALF_COUNT_WAGE_3000_3999", "WAGE_BELOW_3000"]);
    const many = Array.from({ length: 10 }, (_, i) => sa(`s${i}`, 5000));
    expect(computeSaudization([...many, sa("d", 5000, { disabled: true })]).weightedNationals).toBe(14);
    expect(computeSaudization([sa("d", 5000, { disabled: true }), sa("e", 5000)]).weightedNationals).toBe(2);
  });

  it("classifies bands from fixed or logarithmic thresholds and computes hires needed", () => {
    expect(classifyBand(25, 50, thresholds)).toBe("MID_GREEN");
    expect(classifyBand(5, 50, thresholds)).toBe("RED");
    const log = { LOW_GREEN: { a: 2, b: 2 }, MID_GREEN: { a: 3, b: 5 }, HIGH_GREEN: { a: 4, b: 8 }, PLATINUM: { a: 5, b: 12 } };
    expect(classifyBand(15, 20, log)).toBe("MID_GREEN"); // low 7.99, mid 13.99, high 19.98
    const workers = [sa("a", 5000), ...Array.from({ length: 9 }, (_, i) => ex(`x${i}`))];
    const s = nitaqatStatus(workers, thresholds);
    expect(s.band).toBe("LOW_GREEN");
    expect(s.saudisNeededForNextBand).toBe(2); // (1+2)/(3+9) = 25%
    expect(s.bufferBeforeDowngrade).toBe(0);
    const sim = simulateNitaqat(workers, { hire: [{ national: true, gosiWage: fromSar(4000) }, { national: true, gosiWage: fromSar(4000) }] }, thresholds);
    expect(sim.after.band).toBe("MID_GREEN");
    expect(sim.bandChanged).toBe(true);
    const recs = saudizationRecommendations([...workers, sa("h", 3500)], nitaqatStatus([...workers, sa("h", 3500)], thresholds));
    expect(recs.map((r) => r.code)).toContain("RAISE_HALF_COUNT_WAGES");
  });
});

describe("WPS", () => {
  it("validates Saudi IBANs with mod-97", () => {
    expect(isValidSaudiIban(VALID_IBAN)).toBe(true);
    expect(isValidSaudiIban("SA03 8000 0000 6080 1016 7519")).toBe(true);
    expect(isValidSaudiIban("SA0480000000608010167519")).toBe(false);
    expect(isValidSaudiIban("AE070331234567890123456")).toBe(false);
  });
  it("builds the payroll and a CSV salary file, flagging blocking issues", () => {
    const p = computePayroll([
      { employeeId: "e1", fullName: "أحمد", idNumber: "1012345678", iban: VALID_IBAN, basic: fromSar(5000), housing: fromSar(1250), otherAllowances: fromSar(500), deductions: fromSar(562.5) },
      { employeeId: "e2", fullName: "Ravi, K", idNumber: "x", iban: "SA00", basic: fromSar(3000), housing: 0, otherAllowances: 0, deductions: 0 },
    ]);
    expect(p.rows[0]!.net).toBe(fromSar(6187.5));
    expect(p.rows[1]!.issues).toEqual(["INVALID_IBAN", "MISSING_ID"]);
    expect(p.blocking).toBe(1);
    const csv = GENERIC_WPS_CSV.format({ employerCr: "1010123456", employerMolId: null, period: "2026-11", payDate: d("2026-11-28"), rows: p.rows });
    expect(csv.split("\r\n")[1]).toContain("SA0380000000608010167519,80,5000.00,1250.00,500.00,562.50,6187.50");
    expect(csv).toContain('"Ravi, K"');
  });
  it("flags GOSI wage mismatches and late salaries", () => {
    const m = gosiWageMismatches([
      { employeeId: "a", paidBasicPlusHousing: fromSar(6000), gosiRegisteredWage: fromSar(4000) },
      { employeeId: "b", paidBasicPlusHousing: fromSar(4000), gosiRegisteredWage: fromSar(4000) },
      { employeeId: "c", paidBasicPlusHousing: fromSar(4000), gosiRegisteredWage: null },
    ]);
    expect(m.map((x) => x.kind)).toEqual(["UNDER_REGISTERED", "NOT_REGISTERED"]);
    expect(salaryDaysLate("2026-11", null, d("2026-12-14"))).toBe(13);
    expect(salaryDaysLate("2026-11", d("2026-11-28"), d("2026-12-14"))).toBe(0);
  });
});

describe("licences and cash flow", () => {
  it("rates expiry urgency", () => {
    const now = d("2026-12-14");
    expect(expiryStatus(d("2026-12-10"), now).status).toBe("EXPIRED");
    expect(expiryStatus(d("2026-12-20"), now).status).toBe("CRITICAL");
    expect(expiryStatus(d("2027-01-10"), now).status).toBe("WARNING");
    const r = licenseReport([{ id: "1", type: "COMMERCIAL_REGISTRATION", name: "CR", expiresAt: d("2027-03-14") }, { id: "2", type: "IQAMA", name: "x", expiresAt: d("2026-12-01") }], now);
    expect(r.rows[0]!.id).toBe("2");
    expect(r.rows[1]!.remindToday).toBe(true); // exactly 90 days
  });
  it("projects weekly balances and ages receivables", () => {
    const now = d("2026-12-14"); // Monday → week starts Sunday 13th
    const p = projectCashFlow(fromSar(10000), [
      { date: d("2026-12-01"), amount: fromSar(2000), kind: "RECEIVABLE", label: "overdue" },
      { date: d("2026-12-24"), amount: -fromSar(15000), kind: "PAYROLL", label: "payroll" },
    ], now, 4);
    expect(p.weeks[0]!.closingBalance).toBe(fromSar(12000));
    expect(p.weeks[1]!.closingBalance).toBe(-fromSar(3000));
    expect(p.lowBalanceWeek?.toISOString().slice(0, 10)).toBe("2026-12-20");
    const a = ageReceivables([{ issuedAt: d("2026-09-01"), outstanding: 100 }, { issuedAt: d("2026-12-01"), outstanding: 50 }], now);
    expect(a).toMatchObject({ current: 50, d61_90: 100 });
  });
});
