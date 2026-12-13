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
