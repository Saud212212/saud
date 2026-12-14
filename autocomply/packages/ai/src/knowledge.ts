/**
 * Curated compliance knowledge base used to ground the assistant. Every entry names its official
 * source so answers can cite it. Facts change: entries carry a review date.
 * قاعدة معرفة منتقاة لتأسيس إجابات المساعد، ولكل معلومة مصدرها الرسمي وتاريخ مراجعتها.
 */
export interface KnowledgeEntry {
  readonly id: string;
  readonly topic: "VAT" | "EINVOICING" | "ZAKAT" | "WHT" | "GOSI" | "NITAQAT" | "WPS" | "LABOR" | "LICENSING";
  readonly titleAr: string;
  readonly textAr: string;
  readonly keywords: readonly string[];
  readonly source: string;
  readonly reviewedAt: string;
}

export const KNOWLEDGE_BASE: readonly KnowledgeEntry[] = [
  { id: "vat-rate", topic: "VAT", titleAr: "نسبة ضريبة القيمة المضافة", textAr: "النسبة الأساسية لضريبة القيمة المضافة في المملكة 15٪ منذ 1 يوليو 2020. بعض التوريدات خاضعة للنسبة الصفرية (مثل الصادرات) وبعضها معفى (مثل بعض الخدمات المالية والتأجير السكني).", keywords: ["نسبة", "ضريبة", "القيمة", "المضافة", "15", "vat", "rate"], source: "https://zatca.gov.sa", reviewedAt: "2026-12-14" },
  { id: "vat-filing", topic: "VAT", titleAr: "مواعيد إقرار ضريبة القيمة المضافة", textAr: "المنشآت التي تتجاوز توريداتها الخاضعة 40 مليون ريال سنوياً تقدم إقراراً شهرياً، وغيرها ربع سنوي. يُقدَّم الإقرار ويُسدَّد بنهاية الشهر التالي لنهاية الفترة الضريبية.", keywords: ["إقرار", "موعد", "شهري", "ربع", "سنوي", "تقديم", "مهلة", "return", "deadline"], source: "https://zatca.gov.sa", reviewedAt: "2026-12-14" },
  { id: "vat-penalties", topic: "VAT", titleAr: "غرامات ضريبة القيمة المضافة", textAr: "غرامة التأخر في تقديم الإقرار تتراوح بين 5٪ و25٪ من الضريبة المستحقة، وغرامة التأخر في السداد 5٪ من الضريبة غير المسددة عن كل شهر أو جزء منه. تحقق من مبادرات الإعفاء من الغرامات السارية على موقع الهيئة.", keywords: ["غرامة", "غرامات", "تأخير", "تأخر", "penalty", "late"], source: "https://zatca.gov.sa", reviewedAt: "2026-12-14" },
  { id: "vat-corrections", topic: "VAT", titleAr: "تصحيح أخطاء الإقرارات السابقة", textAr: "يمكن تصحيح خطأ صافي لا يتجاوز 5,000 ريال في إقرار الفترة الحالية. الأخطاء الأكبر تحتاج إفصاحاً طوعياً عبر بوابة الهيئة.", keywords: ["تصحيح", "خطأ", "إفصاح", "طوعي", "تعديل", "correction"], source: "https://zatca.gov.sa", reviewedAt: "2026-12-14" },
  { id: "einv-phase2", topic: "EINVOICING", titleAr: "المرحلة الثانية من الفوترة الإلكترونية", textAr: "في مرحلة الربط والتكامل تُرسل الفاتورة الضريبية (بين المنشآت) إلى منصة فاتورة لاعتمادها قبل تسليمها للمشتري، أما الفاتورة المبسطة (للأفراد) فتُسلَّم للعميل ثم يُبلَّغ عنها خلال 24 ساعة من إصدارها. كل فاتورة تحمل ختماً تشفيرياً ورمز QR وتسلسلاً مرتبطاً بالفاتورة السابقة.", keywords: ["فاتورة", "إلكترونية", "مرحلة", "ثانية", "ربط", "اعتماد", "إبلاغ", "مبسطة", "ضريبية", "24", "ساعة", "einvoice", "fatoora", "clearance", "reporting"], source: "https://zatca.gov.sa/ar/E-Invoicing", reviewedAt: "2026-12-14" },
  { id: "einv-notes", topic: "EINVOICING", titleAr: "الإشعار الدائن والمدين", textAr: "عند تعديل فاتورة صادرة لا تُعدَّل الفاتورة نفسها، بل يُصدر إشعار دائن (لتخفيض المبلغ أو الإلغاء) أو إشعار مدين (لزيادته)، ويجب أن يشير الإشعار إلى رقم الفاتورة الأصلية ويذكر سبب الإصدار.", keywords: ["إشعار", "دائن", "مدين", "إلغاء", "تعديل", "مرتجع", "credit", "debit", "note"], source: "https://zatca.gov.sa/ar/E-Invoicing", reviewedAt: "2026-12-14" },
  { id: "record-retention", topic: "VAT", titleAr: "مدة الاحتفاظ بالسجلات", textAr: "يجب الاحتفاظ بالفواتير والسجلات الضريبية مدة لا تقل عن 6 سنوات، وتمتد المدة لبعض الأصول مثل العقارات والأصول الرأسمالية.", keywords: ["احتفاظ", "أرشفة", "سجلات", "سنوات", "حفظ", "archive", "retention"], source: "https://zatca.gov.sa", reviewedAt: "2026-12-14" },
  { id: "zakat-basics", topic: "ZAKAT", titleAr: "الزكاة على المنشآت", textAr: "تُحسب الزكاة بنسبة 2.5٪ على الوعاء الزكوي للسنة الهجرية (وتُعدَّل للسنة الميلادية بنسبة 365/354)، ولا يقل الوعاء عن صافي الربح المعدّل. يُقدَّم الإقرار الزكوي خلال 120 يوماً من نهاية السنة المالية.", keywords: ["زكاة", "زكوي", "وعاء", "2.5", "120", "zakat"], source: "https://zatca.gov.sa", reviewedAt: "2026-12-14" },
  { id: "wht-rates", topic: "WHT", titleAr: "نسب ضريبة الاستقطاع", textAr: "تُستقطع الضريبة من المدفوعات لغير المقيمين: 20٪ لأتعاب الإدارة، 15٪ للإتاوات والخدمات المدفوعة لمركز رئيسي أو شركة مرتبطة وأي مدفوعات أخرى، و5٪ للإيجار وتذاكر الطيران والشحن والأرباح الموزعة وعوائد القروض والتأمين والخدمات الفنية والاستشارية والاتصالات الدولية لغير المرتبطين. تُسدَّد خلال الأيام العشرة الأولى من الشهر التالي للدفع، وقد تخفضها اتفاقيات منع الازدواج الضريبي.", keywords: ["استقطاع", "غير", "مقيم", "إتاوات", "أتعاب", "إدارة", "withholding", "wht"], source: "https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Simplified-Guideline-for-Tax-Withholding.pdf", reviewedAt: "2026-12-14" },
  { id: "gosi-rates", topic: "GOSI", titleAr: "نسب اشتراكات التأمينات الاجتماعية", textAr: "للسعودي المسجّل قبل 3 يوليو 2024: 9٪ معاشات على الموظف و9٪ على صاحب العمل، و0.75٪ ساند على كل منهما، و2٪ أخطار مهنية على صاحب العمل. لغير السعودي: 2٪ أخطار مهنية على صاحب العمل فقط. الحد الأعلى للأجر الخاضع 45,000 ريال.", keywords: ["تأمينات", "اشتراك", "نسبة", "معاشات", "ساند", "أخطار", "gosi"], source: "https://www.gosi.gov.sa", reviewedAt: "2026-12-14" },
  { id: "gosi-new-law", topic: "GOSI", titleAr: "نظام التأمينات الجديد للمشتركين الجدد", textAr: "نظام التأمينات الاجتماعية الجديد يسري على السعوديين الذين يدخلون سوق العمل لأول مرة من 3 يوليو 2024 دون مدد اشتراك سابقة. ترتفع نسبة فرع المعاشات تدريجياً 0.5٪ سنوياً لكل من الموظف وصاحب العمل بدءاً من يوليو 2025 حتى تصل 11٪ بدلاً من 9٪.", keywords: ["نظام", "جديد", "تأمينات", "2024", "11", "معاشات", "زيادة"], source: "https://www.gosi.gov.sa", reviewedAt: "2026-12-14" },
  { id: "nitaqat-count", topic: "NITAQAT", titleAr: "احتساب السعوديين في نطاقات", textAr: "يُحتسب السعودي موظفاً كاملاً إذا كان أجره المسجّل في التأمينات 4,000 ريال أو أكثر، ونصف موظف إذا كان بين 3,000 و3,999 ريال، ولا يُحتسب إذا قل عن 3,000 ريال. السعودي من ذوي الإعاقة يُحتسب بأربعة ما لم تتجاوز نسبتهم 10٪ من السعوديين. مواطنو دول الخليج يُحتسبون كالسعوديين. حدود النطاقات تختلف حسب النشاط والحجم وتظهر في منصة قوى.", keywords: ["نطاقات", "توطين", "سعودة", "احتساب", "نصف", "4000", "3000", "nitaqat", "saudization"], source: "https://www.hrsd.gov.sa", reviewedAt: "2026-12-14" },
  { id: "wps", topic: "WPS", titleAr: "حماية الأجور", textAr: "يلزم برنامج حماية الأجور المنشآت بصرف الرواتب عبر البنوك ورفع ملف الأجور في منصة مدد، ويُقارن الأجر المدفوع بالأجر المسجل في العقد والتأمينات. التأخر أو عدم المطابقة يعرّض المنشأة لإيقاف بعض الخدمات والغرامات.", keywords: ["حماية", "الأجور", "رواتب", "مدد", "ملف", "wps", "mudad", "salary"], source: "https://www.hrsd.gov.sa", reviewedAt: "2026-12-14" },
  { id: "eos", topic: "LABOR", titleAr: "مكافأة نهاية الخدمة", textAr: "وفق المادة 84 من نظام العمل: أجر نصف شهر عن كل سنة من السنوات الخمس الأولى، وأجر شهر عن كل سنة بعدها، على أساس آخر أجر. عند الاستقالة (المادة 85): لا شيء قبل سنتين، وثلث المكافأة من 2 إلى 5 سنوات، وثلثاها من 5 إلى 10، وكاملة بعد 10 سنوات.", keywords: ["نهاية", "الخدمة", "مكافأة", "استقالة", "84", "85", "end", "service"], source: "https://www.hrsd.gov.sa", reviewedAt: "2026-12-14" },
  { id: "licenses", topic: "LICENSING", titleAr: "تجديد التراخيص", textAr: "السجل التجاري يُؤكَّد سنوياً عبر منصة المركز السعودي للأعمال، ورخصة البلدية عبر منصة بلدي، وشهادة السلامة عبر منصة سلامة للدفاع المدني. انتهاء أي منها قد يوقف الخدمات الحكومية للمنشأة.", keywords: ["رخصة", "سجل", "تجاري", "بلدية", "بلدي", "دفاع", "مدني", "تجديد", "license"], source: "https://business.sa", reviewedAt: "2026-12-14" },
];

const DIACRITICS = /[ً-ْـ]/g;

/** Normalise Arabic for matching (alef forms, taa marbuta, yaa, diacritics). / توحيد الحروف. */
export function normalizeArabic(s: string): string {
  return s
    .toLowerCase()
    .replace(DIACRITICS, "")
    .replace(/[إأآا]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[ىي]/g, "ي")
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
}

const tokens = (s: string) => normalizeArabic(s).split(/[^\p{L}\p{N}.]+/u).filter((t) => t.length > 1);

/**
 * Keyword retrieval with Arabic prefix stripping (ال/و/ب/ل/ف). Small corpus → no vector DB needed.
 * استرجاع بالكلمات المفتاحية مع إزالة السوابق العربية.
 */
export function retrieve(question: string, k = 3, kb: readonly KnowledgeEntry[] = KNOWLEDGE_BASE): KnowledgeEntry[] {
  const strip = (t: string) => t.replace(/^(وال|بال|لل|فال|ال|و|ب|ل|ف)(?=\p{L}{3,})/u, "");
  const q = new Set(tokens(question).map(strip));
  const scored = kb.map((e) => {
    const kw = new Set([...e.keywords.flatMap(tokens), ...tokens(e.titleAr)].map(strip));
    let score = 0;
    for (const t of q) if (kw.has(t)) score += 2;
    for (const t of q) if (normalizeArabic(e.textAr).includes(t) && t.length > 2) score += 0.5;
    return { e, score };
  });
  return scored.filter((s) => s.score >= 2).sort((a, b) => b.score - a.score).slice(0, k).map((s) => s.e);
}
