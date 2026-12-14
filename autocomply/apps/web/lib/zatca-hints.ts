/**
 * Suggested fix for a ZATCA validation message, matched on its wording (ZATCA returns English
 * text). A hint, not a ruling: the message itself is always shown next to it.
 * اقتراح حل لرسالة رفض من الهيئة بحسب نصها؛ الرسالة الأصلية تُعرض دائماً بجانبه.
 */
const HINTS: [RegExp, string][] = [
  [/building\s*number/i, "رقم المبنى يجب أن يكون 4 أرقام في عنوان البائع أو المشتري."],
  [/postal/i, "الرمز البريدي يجب أن يكون 5 أرقام."],
  [/vat\s*(registration)?\s*number|BT-31|BT-48/i, "تحقق من الرقم الضريبي: 15 رقماً يبدأ وينتهي بالرقم 3."],
  [/previous invoice hash|PIH|invoice counter|ICV/i, "خلل في تسلسل الفواتير (العداد أو التجزئة السابقة). لا تعيد الإصدار يدوياً وتواصل مع الدعم."],
  [/signature|certificate|stamp/i, "مشكلة في التوقيع أو الشهادة: تأكد من تفعيل وحدة الفوترة أو أعد التسجيل برمز OTP جديد."],
  [/billing reference|original invoice|BT-25/i, "الإشعار الدائن أو المدين يجب أن يشير إلى رقم الفاتورة الأصلية."],
  [/buyer|BG-7/i, "الفاتورة الضريبية تتطلب بيانات المشتري كاملة (الاسم والعنوان والرقم الضريبي إن وجد)."],
  [/exemption|VATEX/i, "البنود المعفاة أو الصفرية تحتاج رمز سبب الإعفاء الصحيح."],
  [/total|amount|rounding/i, "تحقق من المبالغ والتقريب: ضريبة كل بند 15٪ من صافيه مقربة لأقرب هللة."],
];

export function zatcaHint(message: string): string | null {
  return HINTS.find(([re]) => re.test(message))?.[1] ?? null;
}
