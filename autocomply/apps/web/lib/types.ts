export interface Invoice {
  id: string; number: string; profile: "standard" | "simplified"; kind: string; status: string; icv: number;
  totalExclVat: number; totalVat: number; totalInclVat: number; amountPaid: number; issuedAt: string; customerName: string | null;
}
export interface Dashboard {
  stats: { invoicesThisMonth: number; revenueThisMonth: number; vatThisMonth: number; outstanding: number; rejected: number; pendingRetry: number };
  deadlines: { kind: string; dueDate: string; daysLeft: number }[];
  subscription: { planId: string; planNameAr: string; status: string; currentPeriodEnd: string; active: boolean } | null;
  egs: { status: string; environment: string } | null;
  health: { score: number; findings: { code: string; points: number }[] };
}
export interface Me { user: { fullName: string; email: string } | null; role: string; tenant: { legalNameAr: string; vatNumber: string } | null }

export interface Alert { code: string; severity: "HIGH" | "MEDIUM" | "LOW"; titleAr: string; dueDate: string | null; daysLeft: number | null; link: string }
export interface Overview {
  health: { score: number; findings: { code: string; points: number; labelAr: string }[] };
  alerts: Alert[];
  vat: { periodStart: string; periodEnd: string; dueDate: string; netVatDue: number };
  nitaqat: { ratePct: number; band: string | null; workers: number };
  employees: number;
}
export interface Employee {
  id: string; fullName: string; nationality: "SAUDI" | "NON_SAUDI"; nationalId: string | null; basicWage: number; housingAllowance: number; otherAllowances: number;
  iban: string | null; jobTitle: string | null; hireDate: string; iqamaExpiry: string | null; terminatedAt: string | null; gosiRegisteredWage: number | null; gccNational: boolean;
}
export interface PayrollRun { id: string; period: string; status: "DRAFT" | "APPROVED" | "PAID"; paidAt: string | null; items: { employeeId: string; fullName: string; net: number; iban: string }[] }
export interface Nitaqat {
  totalWorkers: number; expatWorkers: number; nationalHeadcount: number; weightedNationals: number; ratePct: number; band: string | null; bandLabelAr: string | null;
  nextBand: string | null; saudisNeededForNextBand: number | null; bufferBeforeDowngrade: number | null; thresholdsConfigured: boolean;
  recommendations: { code: string; messageAr: string }[];
}
export interface VatReturn {
  periodStart: string; periodEnd: string; dueDate: string | null; netVatDue: number; totalOutputVat: number; totalInputVat: number; nonDeductibleInputVat: number;
  boxes: { box: number; labelAr: string; amount: number; adjustment: number; vat: number }[];
}
export interface Purchase { id: string; supplierName: string; supplierVatNumber: string | null; invoiceNumber: string | null; issueDate: string; type: string; category: string; netAmount: number; vatAmount: number; deductible: boolean; source: string }
export interface LicenseRow { id: string; type: string; labelAr: string; name: string; number: string | null; expiresAt: string; status: string; daysLeft: number; editable: boolean }
export interface BankTx { id: string; bookedAt: string; amount: number; description: string; reference: string | null; matchedInvoiceId: string | null }
export interface Settings {
  vatFrequency: "MONTHLY" | "QUARTERLY"; zakatCalendar: "HIJRI" | "GREGORIAN"; nitaqatThresholds: Record<string, number | { a: number; b: number }> | null; nitaqatActivity: string | null;
  salaryDueDay: number; molEstablishmentId: string | null; alertWebhookUrl: string | null; bankOpeningBalance: number;
}
