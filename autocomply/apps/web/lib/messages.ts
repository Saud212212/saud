/**
 * Arabic text for result codes returned to pages (?ok= / ?error=).
 * نصوص عربية لرموز النتائج.
 */
export const OK_AR: Record<string, string> = {
  SETTINGS_SAVED: "تم حفظ الإعدادات.",
  EGS_ONBOARDED: "تم تسجيل وحدة الفوترة وحصلت على شهادة الامتثال. الخطوة التالية: تفعيل الإنتاج.",
  EGS_ACTIVATED: "اجتازت النماذج فحص الامتثال وتم التحويل إلى شهادة الإنتاج.",
  EMPLOYEE_ADDED: "تمت إضافة الموظف.",
  EMPLOYEE_UPDATED: "تم تحديث بيانات الموظف.",
  PAYROLL_CREATED: "تم إنشاء مسير الرواتب كمسودة.",
  PAYROLL_APPROVED: "تم اعتماد المسير ويمكن تنزيل ملف حماية الأجور.",
  PAYROLL_PAID: "تم تسجيل صرف الرواتب.",
  PURCHASE_ADDED: "تمت إضافة المشتريات.",
  PURCHASE_DELETED: "تم حذف المشتريات.",
  WHT_ADDED: "تم تسجيل الدفعة وحساب ضريبة الاستقطاع.",
  LICENSE_ADDED: "تمت إضافة الترخيص.",
  LICENSE_DELETED: "تم حذف الترخيص.",
  STATEMENT_IMPORTED: "تم استيراد كشف الحساب.",
  RECONCILED: "تمت المطابقة التلقائية وتسجيل المدفوعات المطابقة.",
  NOTE_ISSUED: "تم إصدار الإشعار وإرساله للهيئة.",
  KEY_REVOKED: "تم إلغاء مفتاح الربط.",
  STORE_DISCONNECTED: "تم فصل المتجر.",
};

export const ERROR_AR: Record<string, string> = {
  EXPORT_RANGE: "اختر فترة لا تزيد على سنة، وتاريخ البداية قبل النهاية.",
  EXPORT_TOO_LARGE: "الفترة تضم أكثر من 2000 فاتورة؛ اختر فترة أقصر.",
  SECRET_REQUIRED: "أدخل مفتاح توقيع الويب هوك من لوحة شركاء سلة.",
  VALIDATION: "يرجى مراجعة الحقول المدخلة.",
  ENTITLEMENT_FEATURE: "هذه الميزة غير متاحة في خطتك الحالية.",
  ENTITLEMENT_INACTIVE: "الاشتراك منتهٍ.",
  ENTITLEMENT_EMPLOYEE_QUOTA: "بلغت الحد الأعلى لعدد الموظفين في خطتك.",
  ENTITLEMENT_INVOICE_QUOTA: "بلغت الحد الشهري للفواتير في خطتك.",
  FORBIDDEN: "لا تملك صلاحية لهذا الإجراء.",
  RATE_LIMITED: "محاولات كثيرة، حاول بعد دقيقة.",
  NETWORK: "تعذّر الاتصال بالخادم.",
  ID_MISMATCH: "رقم الإقامة لغير السعودي يبدأ بالرقم 2.",
  PAYROLL_EXISTS: "يوجد مسير رواتب لهذا الشهر مسبقاً.",
  PAYROLL_HAS_ISSUES: "لا يمكن الاعتماد: يوجد موظفون بآيبان أو رقم هوية غير صحيح.",
  NO_EMPLOYEES: "أضف الموظفين أولاً.",
  INVALID_STATE: "الإجراء غير متاح في حالة المسير الحالية.",
  VAT_ON_NON_STANDARD: "المشتريات المعفاة أو الصفرية لا تحمل ضريبة.",
  STATEMENT_INVALID: "تعذّرت قراءة الملف: يلزم عمود للتاريخ والوصف والمبلغ (أو مدين ودائن).",
  FILE_TOO_LARGE: "حجم الملف كبير جداً.",
  NOTHING_TO_READ: "الصق رمز QR أو ارفع صورة الفاتورة.",
  QR_INVALID: "هذا ليس رمز QR صادراً وفق مواصفات الهيئة.",
  IMAGE_INVALID: "الملف لا يطابق نوع الصورة.",
  OCR_UNAVAILABLE: "قراءة الصور غير مفعّلة على الخادم.",
  ONBOARDING_UNAVAILABLE: "خدمة الربط غير متاحة حالياً.",
  ACTIVATION_UNAVAILABLE: "خدمة التفعيل غير متاحة حالياً.",
  EGS_NOT_IN_COMPLIANCE: "الوحدة ليست في مرحلة الامتثال.",
  EGS_INCOMPLETE: "بيانات شهادة الامتثال ناقصة؛ أعد التسجيل برمز OTP جديد.",
  EGS_NOT_ONBOARDED: "سجّل وحدة الفوترة برمز OTP أولاً.",
  INVOICE_INVALID: "بيانات الإشعار لا تطابق قواعد الهيئة.",
  HTTP_422: "تعذّر إتمام العملية: تحقق من البيانات.",
  HTTP_404: "العنصر غير موجود.",
};

export const msg = (sp: { ok?: string; error?: string }) => ({
  ok: sp.ok ? OK_AR[sp.ok] ?? "تمت العملية." : undefined,
  error: sp.error ? ERROR_AR[sp.error] ?? "تعذّر إتمام العملية." : undefined,
});
