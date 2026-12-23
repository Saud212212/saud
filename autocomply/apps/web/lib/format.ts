/** Formatting helpers (amounts arrive as integer halalas). / أدوات التنسيق. */
const sarFmt = new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency: "SAR", minimumFractionDigits: 2 });

export const sar = (halalas: number) => sarFmt.format(halalas / 100);

export const date = (iso: string | Date) =>
  new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { year: "numeric", month: "short", day: "numeric", timeZone: "Asia/Riyadh" }).format(new Date(iso));

export const STATUS_AR: Record<string, { label: string; tone: string }> = {
  REPORTED: { label: "مُبلَّغ", tone: "bg-emerald-100 text-emerald-800" },
  CLEARED: { label: "مُعتمد", tone: "bg-emerald-100 text-emerald-800" },
  SIGNED: { label: "موقّع", tone: "bg-sky-100 text-sky-800" },
  PENDING_RETRY: { label: "بانتظار الإرسال", tone: "bg-amber-100 text-amber-800" },
  REJECTED: { label: "مرفوض", tone: "bg-rose-100 text-rose-800" },
};

export const FINDING_AR: Record<string, string> = {
  EGS_NOT_ONBOARDED: "لم يتم ربط وحدة الفوترة بمنصة فاتورة (ZATCA)",
  REJECTED_INVOICES: "توجد فواتير مرفوضة من الهيئة تحتاج إلى معالجة",
  UNREPORTED_INVOICES: "فواتير لم تُرسل بعد — يجب الإبلاغ خلال 24 ساعة",
  SUBSCRIPTION_INACTIVE: "الاشتراك غير فعّال",
  VAT_RETURN_DUE_SOON: "موعد إقرار ضريبة القيمة المضافة خلال 3 أيام",
};

export const DEADLINE_AR: Record<string, string> = {
  VAT_RETURN: "إقرار ضريبة القيمة المضافة",
  ZAKAT_RETURN: "الإقرار الزكوي",
};
