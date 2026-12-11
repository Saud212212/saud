# حالة التكاملات — AutoComply.sa

تاريخ الفحص: 2026-12-11

## 1) أدوات Claude (Connectors / MCP) المهمة للمشروع

| المنصة | الحالة | ملاحظة |
|---|---|---|
| GitHub (`saud212212/saud`) | ✅ تعمل | صلاحيات كاملة (admin/push) |
| Vercel | ✅ تعمل | الفريق: `saud212212s-projects` |
| Context7 (وثائق المكتبات) | ✅ تعمل | |
| Gmail / Google Calendar / Sheets / Slides | ✅ تعمل | |
| Docusign | ✅ تعمل | لتوقيع عقود العملاء |
| Supabase | ⚠️ تحتاج إعادة ربط | من إعدادات Connectors في claude.ai |
| Stripe | ⚠️ تحتاج إعادة ربط | اختياري (السوق السعودي: Moyasar/HyperPay/Tap) |
| Google Drive | ⚠️ تحتاج إعادة ربط | |
| Slack / Notion / Linear | ⚠️ تحتاج إعادة ربط أو إكمال الربط | اختياري لإدارة الفريق |
| Sentry | ❌ غير مثبت | موصى به لمراقبة الأخطاء |
| AWS MCP | ❌ غير مثبت | موصى به (الاستضافة في منطقة AWS السعودية) |

> لا أستطيع ربط هذه المنصات بنفسي (تتطلب تسجيل دخول OAuth منك).
> اربطها من: claude.ai ← Settings ← Connectors.

## 2) الوصول الشبكي من بيئة التطوير (للاختبار الحي على Sandbox)

| الجهة | Host | الحالة |
|---|---|---|
| ZATCA فاتورة | `gw-fatoora.zatca.gov.sa` | ❌ محجوب |
| Moyasar | `api.moyasar.com` | ❌ محجوب |
| Tap | `api.tap.company` | ❌ محجوب |
| HyperPay | `eu-test.oppwa.com`, `eu-prod.oppwa.com` | ❌ محجوب |
| OpenAI | `api.openai.com` | ❌ محجوب |
| Supabase API | `api.supabase.com` | ❌ محجوب |
| npm / PyPI / GitHub / AWS (`*.amazonaws.com`) | | ✅ متاح |

طلب إضافة هذه الـ hosts فشل لأن نسخة تطبيق Claude على الجوال لا تدعم نافذة الموافقة.
الحل: افتح الجلسة من claude.ai على الكمبيوتر واطلب "أضف الـ hosts"، أو أضفها يدوياً من
إعدادات البيئة `saud` ← Network ← Allowed hosts.

## 3) تكاملات لا يمكن "ربطها" — تُبنى داخل الكود وتحتاج اعتمادات رسمية منك

| الجهة | المطلوب منك |
|---|---|
| ZATCA (المرحلة 2) | تسجيل في بوابة فاتورة + OTP لإصدار CSID (Compliance ثم Production) |
| GOSI | اتفاقية تكامل/مزود خدمة معتمد — لا يوجد API عام مفتوح |
| قوى / نطاقات (MHRSD) | شراكة رسمية — لا يوجد API عام مفتوح |
| مقيم (Muqeem) | حساب مقيم للمنشأة + اشتراك خدمة الربط |
| SAMA Open Banking | ترخيص/تسجيل في Sandbox البنك المركزي (الإطار ما زال يُطرح تدريجياً) |
| SADAD / SARIE | عبر بنك أو بوابة دفع شريكة (لا وصول مباشر للشركات الناشئة) |
| Moyasar / HyperPay / Tap | حساب تاجر + مفاتيح Test |
| OpenAI أو Claude | مفتاح API |

هذه ستُبنى كـ adapters بواجهة موحدة + Mock للتطوير، وتُفعّل عند توفر الاعتمادات.

## 4) أدوات محلية في بيئة التطوير

Node 22.23 · pnpm 10.28 · Docker 29.9 · PostgreSQL 16.15 · Redis 7.0 — ✅ كلها متوفرة.

## 5) ملاحظة عن المستودع

المستودع الحالي يحتوي مشروع **ClinicOS** (إدارة عيادات) و `paysecure-complete.zip`.
قرار مطلوب قبل البدء: هل يُبنى AutoComply.sa كـ Monorepo جديد في نفس المستودع
(ونقل ClinicOS إلى مجلد مستقل/أرشفته) أم في مستودع جديد؟
