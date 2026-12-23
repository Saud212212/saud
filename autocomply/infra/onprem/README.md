# التشغيل الداخلي (On-premise) والعلامة البيضاء / On-premise and white-label

نسخة تعمل بالكامل على خادم داخل شبكة الجهة (حكومية أو خاصة)، بترخيص تعاقدي بدل الاشتراك الشهري،
وباسم الجهة وشعارها وألوانها إن رغبت.

## المتطلبات / Requirements
- خادم Linux عليه Docker وDocker Compose (الحد الأدنى المقترح: 4 أنوية، 8GB ذاكرة، 100GB قرص SSD).
- اسم نطاق داخلي (مثل `compliance.agency.local`) يشير إلى الخادم.
- اتصال صادر إلى منصة فاتورة لدى الهيئة (`gw-fatoora.zatca.gov.sa`) لإبلاغ الفواتير واعتمادها.
  هذا إلزامي؛ بدونه تبقى الفواتير «بانتظار الإرسال».
- اختياري: اتصال صادر إلى بوابة الدفع، وإلى نموذج المساعد الذكي (أو نموذج متوافق داخل الشبكة).

## التثبيت / Install
```sh
cd infra/onprem
./install.sh                 # ينشئ .env بأسرار عشوائية (مرة واحدة)
vi .env                      # DOMAIN و LICENSE_PLAN و LICENSE_UNTIL و CADDY_TLS
docker compose up -d --build
docker compose ps            # كل الخدمات healthy / running
```
ثم افتح `https://<DOMAIN>` وسجّل أول منشأة.

| الخدمة | الدور |
|---|---|
| `caddy` | HTTPS على المنفذين 80/443؛ الوحيدة المكشوفة للشبكة |
| `web` / `api` / `worker` | لوحة التحكم، الواجهة البرمجية، المهام الخلفية (إعادة الإرسال، التنبيهات، الأرشفة) |
| `db` / `redis` | PostgreSQL 16 مع عزل المنشآت (RLS) و Redis؛ على شبكة داخلية بلا منافذ |
| `migrate` | يطبّق ترحيلات قاعدة البيانات عند كل تشغيل ثم يتوقف |
| `backup` | نسخة احتياطية يومية لقاعدة البيانات في `BACKUP_DIR` مع حذف الأقدم من `BACKUP_KEEP_DAYS` |

## الترخيص / Licence
`LICENSE_PLAN` (BASIC أو PROFESSIONAL أو ENTERPRISE) و`LICENSE_UNTIL` (YYYY-MM-DD) يمنحان كل منشأة على
هذا الخادم الخطة المرخصة حتى نهاية ذلك اليوم بتوقيت الرياض. بعده يتوقف إصدار الفواتير حتى يُحدَّث
التاريخ ويُعاد تشغيل `api` و`worker`. الدفع الإلكتروني معطّل افتراضياً (`PAYMENT_PROVIDER=none`).

## الشهادة / TLS
- `CADDY_TLS=internal`: شهادة من جهة إصدار داخلية يولّدها Caddy (ثبّت شهادتها الجذرية على الأجهزة).
- `CADDY_TLS="/certs/fullchain.pem /certs/privkey.pem"`: شهادة الجهة، توضع في `infra/onprem/certs/`.
- `CADDY_TLS=admin@example.sa`: شهادة Let's Encrypt إذا كان النطاق عاماً.

## الأرشيف لسبع سنوات / 7-year archive
افتراضياً تُحفظ نسخ XML في المجلد `/archive` (حجم Docker باسم `archive`). القرص المحلي قابل للتعديل،
فللامتثال الكامل استخدم مخزناً متوافقاً مع S3 يدعم قفل الكائنات (Object Lock) مثل MinIO أو أجهزة
التخزين المؤسسية:
`ARCHIVE_BUCKET` و`ARCHIVE_REGION` و`ARCHIVE_ENDPOINT` و`ARCHIVE_ACCESS_KEY` و`ARCHIVE_SECRET_KEY`.
فعّل على الحاوية Object Lock بوضع COMPLIANCE ومدة احتفاظ 7 سنوات.

## العلامة البيضاء / White-label
`BRAND_NAME` و`BRAND_COLOR` (مثل `#1d4ed8`؛ يُغمَّق تلقائياً حتى يكون النص الأبيض مقروءاً) و`BRAND_LOGO_URL`
(رابط https أو مسار محلي) و`BRAND_TAGLINE` و`BRAND_SUPPORT_EMAIL`. تظهر في لوحة التحكم وصفحة الدخول
وتطبيق الويب القابل للتثبيت وتطبيق المصادقة الثنائية ووصف المدفوعات. تطبيق الجوال يحتاج بناءً خاصاً
باسم الجهة (`apps/mobile/app.json`: الاسم ومعرّف الحزمة و`extra.apiUrl`).

## النسخ الاحتياطي والاستعادة / Backup and restore
النسخ اليومية في `BACKUP_DIR` (افتراضياً `infra/onprem/backups`). انسخها خارج الخادم (موقع آخر أو شريط).
```sh
docker compose stop api worker web
docker compose exec -T db pg_restore --clean --if-exists -U postgres -d autocomply < backups/autocomply-YYYY-MM-DD-HHMM.dump
docker compose start api worker web
```
احتفظ أيضاً بنسخة من `.env`: بدون `SECRETS_KEY` لا يمكن فك تشفير مفاتيح التوقيع لوحدات الفوترة.

## التحديث / Upgrade
```sh
git pull && docker compose up -d --build   # migrate يطبّق الترحيلات الجديدة تلقائياً
```
