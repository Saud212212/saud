import { describe, expect, it } from "vitest";
import {
  applyRateBp, computeEndOfService, computeGosi, computeVatTotals, computeZakat, daysUntil, fromSar,
  halalas, isValidVatNumber, shouldRemind, splitInclusive, toSarString, vatDeadline, vatFilingFrequency, zakatDeadline,
} from "../src/index.js";

describe("money", () => {
  it("parses and formats SAR without float drift", () => {
    expect(fromSar("1250.75")).toBe(125075);
    expect(fromSar("0.1")).toBe(10);
    expect(toSarString(fromSar("1250.75"))).toBe("1250.75");
    expect(toSarString(halalas(-5))).toBe("-0.05");
    expect(() => fromSar("1.234")).toThrow();
  });
  it("rounds half away from zero", () => {
    expect(applyRateBp(halalas(3), 1500)).toBe(0); // 0.45 -> 0
    expect(applyRateBp(halalas(10), 1500)).toBe(2); // 1.5 -> 2
  });
});

describe("vat", () => {
  it("computes line and invoice totals with category breakdown", () => {
    const t = computeVatTotals([
      { quantity: 2, unitPrice: fromSar("100.00"), category: "S" },
      { quantity: 1, unitPrice: fromSar("50.00"), discount: fromSar("10.00"), category: "S" },
      { quantity: 1, unitPrice: fromSar("30.00"), category: "Z", exemptionReasonCode: "VATEX-SA-32" },
    ]);
    expect(t.totalExclVat).toBe(fromSar("270.00"));
    expect(t.totalVat).toBe(fromSar("36.00"));
    expect(t.totalInclVat).toBe(fromSar("306.00"));
    expect(t.breakdown).toHaveLength(2);
  });
  it("requires exemption reason for non-standard categories", () => {
    expect(() => computeVatTotals([{ quantity: 1, unitPrice: halalas(100), category: "E" }])).toThrow(/exemption/);
  });
  it("splits inclusive prices", () => {
    expect(splitInclusive(fromSar("115.00"))).toEqual({ net: fromSar("100.00"), vat: fromSar("15.00") });
  });
  it("validates VAT numbers", () => {
    expect(isValidVatNumber("310122393500003")).toBe(true);
    expect(isValidVatNumber("210122393500003")).toBe(false);
  });
});

describe("gosi", () => {
  it("computes Saudi contributions on basic + housing", () => {
    const c = computeGosi({ nationality: "SAUDI", basicWage: fromSar(8000), housingAllowance: fromSar(2000) });
    expect(c.contributoryWage).toBe(fromSar(10000));
    expect(c.employerTotal).toBe(fromSar(1175)); // 9% + 0.75% + 2%
    expect(c.employeeTotal).toBe(fromSar(975)); // 9% + 0.75%
  });
  it("caps at SAR 45,000 and charges non-Saudis hazards only", () => {
    const c = computeGosi({ nationality: "NON_SAUDI", basicWage: fromSar(60000), housingAllowance: halalas(0) });
    expect(c.contributoryWage).toBe(fromSar(45000));
    expect(c.employerTotal).toBe(fromSar(900));
    expect(c.employeeTotal).toBe(0);
  });
});

describe("end of service", () => {
  it("applies Art. 84 tiers", () => {
    const wage = fromSar(10000);
    expect(computeEndOfService({ lastMonthlyWage: wage, serviceDays: 365 * 4, reason: "TERMINATION_OR_CONTRACT_END" })).toBe(fromSar(20000));
    expect(computeEndOfService({ lastMonthlyWage: wage, serviceDays: 365 * 7, reason: "TERMINATION_OR_CONTRACT_END" })).toBe(fromSar(45000));
  });
  it("applies Art. 85 resignation fractions", () => {
    const wage = fromSar(9000);
    expect(computeEndOfService({ lastMonthlyWage: wage, serviceDays: 365, reason: "RESIGNATION" })).toBe(0);
    expect(computeEndOfService({ lastMonthlyWage: wage, serviceDays: 365 * 3, reason: "RESIGNATION" })).toBe(fromSar(4500));
  });
});

describe("zakat", () => {
  it("applies hijri and gregorian rates", () => {
    expect(computeZakat(fromSar(1_000_000), "HIJRI")).toBe(fromSar(25_000));
    expect(computeZakat(fromSar(1_000_000), "GREGORIAN")).toBe(fromSar("25776.84"));
    expect(computeZakat(fromSar(-5), "HIJRI")).toBe(0);
  });
});

describe("deadlines", () => {
  it("chooses frequency by SAR 40M threshold", () => {
    expect(vatFilingFrequency(fromSar(40_000_001))).toBe("MONTHLY");
    expect(vatFilingFrequency(fromSar(5_000_000))).toBe("QUARTERLY");
  });
  it("computes quarterly VAT due date", () => {
    const d = vatDeadline(new Date("2026-11-15T00:00:00Z"), "QUARTERLY");
    expect(d.periodStart.toISOString().slice(0, 10)).toBe("2026-10-01");
    expect(d.periodEnd.toISOString().slice(0, 10)).toBe("2026-12-31");
    expect(d.dueDate.toISOString().slice(0, 10)).toBe("2027-01-31");
  });
  it("computes zakat due date and reminders", () => {
    const d = zakatDeadline(new Date("2026-12-31T00:00:00Z"));
    expect(d.dueDate.toISOString().slice(0, 10)).toBe("2027-04-30");
    expect(daysUntil(d.dueDate, new Date("2027-04-23T10:00:00Z"))).toBe(7);
    expect(shouldRemind(d, new Date("2027-04-23T10:00:00Z"))).toBe(true);
    expect(shouldRemind(d, new Date("2027-04-22T10:00:00Z"))).toBe(false);
  });
});
