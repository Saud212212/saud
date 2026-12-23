# AutoComply.sa — منصة أتمتة الامتثال للمنشآت السعودية

Monorepo (Turborepo + pnpm) for the AutoComply compliance-automation SaaS: all eight modules of
the product spec, a web dashboard (Arabic, RTL), a mobile app (Expo) and a background worker.

## Modules / الوحدات

| # | Module | What runs today | Needs an outside agreement or licence |
|---|---|---|---|
| 1 | **E-invoicing (ZATCA Phase 2)** | UBL 2.1, invoice hash, ICV/PIH chain (row-locked, tested under concurrency), ECDSA secp256k1 XAdES stamp, QR tags 1–9, tax/simplified invoices + credit/debit notes, reporting & clearance, **retry worker** (24h window, back-off), **production activation** (compliance samples → production CSID), printable invoice with QR, signed XML archive, rejection hints, **integration API keys** for POS/ERP | Official SDK validation (`fatoora -validate`) and a real OTP |
| 2 | **Tax & zakat** | VAT return draft (boxes 1–16) from invoices + purchases, corrections limit, carried-forward credit, what-if simulator, input-VAT deductibility, purchase capture from **ZATCA QR** or **OCR (Tesseract ara+eng)**, withholding tax (Art. 68 rates, treaty relief, due dates), zakat base estimate, deadline reminders 15/7/3/1 | Filing itself stays on the ZATCA portal |
| 3 | **GOSI** | Contributions with the **2024 Social Insurance Law** schedule (9% → 11% by July 2028 for first-time Saudis from 3 July 2024) and the legacy table, CSV contributions file, paid-vs-registered wage mismatches, end-of-service (Art. 84/85) | Registering employees at GOSI by API (GOSI has no public API) |
| 4 | **Nitaqat** | Weighted Saudization (≥4,000 = 1, 3,000–3,999 = ½, disabled ×4 up to 10%, GCC = Saudi), bands from Qiwa thresholds (fixed or `a·ln(n)+b`), hires needed / buffer, simulator, downgrade **prediction** from scheduled departures, recommendations | Band thresholds come from the establishment's Qiwa page |
| 5 | **WPS** | Payroll runs (draft → approved → paid), IBAN mod-97 + ID checks block approval, salary file (generic CSV; bank templates plug in as formatters), late-salary alerts | Upload via Mudad / the employer's bank |
| 6 | **Payments & banking** | Moyasar, HyperPay (with an optional separate mada entity) or Tap hosted checkout + webhooks, bank-statement CSV import (Arabic/English headers), **auto-reconciliation** that records payments, receivables ageing, 8-week cash-flow projection and low-balance alert, Open Banking port | SAMA-licensed account-information provider; SADAD / SARIE / split payments need payment licences |
| 7 | **Licences** | CR, chamber, Balady, civil defence + iqamas and work permits from employee records; alerts at 90/60/30/15/7/1 days | Automatic renewal (no government APIs) |
| 8 | **AI brain** | Grounded Arabic assistant (OpenAI-compatible, GPT-4o by default; falls back to the cited knowledge base without a key), invoice error/anomaly detection, risk predictions, legal savings opportunities, OCR, cross-module **compliance health score** | — |

Cross-module: unified alerts, daily alert digest to a tenant webhook (SSRF-checked), plan gating
(Basic / Professional / Enterprise), RBAC (Owner/Admin/Accountant/HR/Viewer), append-only audit log.

### Add-ons / الخدمات الإضافية
- `GET /v1/addons/catalog`, `POST /v1/addons/orders` → payment page (reference `addon:<tenant>:<order>`). The webhook checks the paid amount against the order.
- Financial report (99 SAR + VAT): generated at payment and stored as bought; shown at `/addons/<id>` and printable to PDF.
- Consulting (500 SAR/hour) and courses (1,999 SAR per attendee): the operations team lists paid orders and schedules them through `/v1/ops/addons` with `Authorization: Bearer $OPS_API_TOKEN`; the note it sets (time, meeting link) is shown to the customer.

### Mobile app / تطبيق الجوال
`apps/mobile` (Expo, iOS and Android, RTL Arabic): sign-in with two-factor, compliance score and alerts, invoices (list, detail, issue a simplified invoice, share a payment link), VAT return draft, GOSI / Nitaqat / payroll, licenses and iqamas, cash flow, assistant, add-on orders. Tokens live in the device keychain. `pnpm --filter @autocomply/mobile web` opens a browser preview (tokens kept in memory only). Data entry beyond invoicing stays on the web dashboard.

### On-premise and white-label / التشغيل الداخلي والعلامة البيضاء
`infra/onprem/` runs the whole platform on one server in the customer's network (Caddy TLS, nightly backups, contract licence instead of payments). `BRAND_*` settings rebrand the dashboard for partners. See `infra/onprem/README.md`.

## Layout

| Path | What it is |
|---|---|
| `packages/compliance-core` | Money in halalas; VAT, VAT return, WHT, zakat, GOSI (2024 law), Nitaqat, WPS, licences, cash flow, deadlines |
| `packages/zatca` | Fatoora Phase 2: UBL, hash, chain, signer, QR, CSR, API client |
| `packages/ai` | Anomalies, predictions, savings, OCR + QR capture, knowledge base, assistant |
| `packages/auth` | scrypt, JWT, RBAC, plans & entitlements |
| `packages/payments` | Provider port, Moyasar, HyperPay, Tap, reconciliation, platform fee |
| `packages/db` | Prisma 7 schema + SQL migrations with Row-Level Security on every tenant table |
| `apps/api` | Fastify 5 API (`src/server.ts`) and BullMQ worker (`src/worker.ts`) |
| `apps/web` | Next.js 16 dashboard (BFF: tokens only in httpOnly cookies), PWA manifest |
| `apps/mobile` | Expo (SDK 58) app: sign-in, compliance overview & alerts, invoices, assistant |
| `infra/` | Dockerfile + docker-compose (Postgres, Redis, migrate, api, worker, web) |
| `.github/workflows/autocomply.yml` | CI: type checks, all tests on Postgres + Redis, dependency audit |

## Multi-tenancy (two layers)
1. Every store method takes `tenantId` from the verified token only — never from the body.
2. PostgreSQL RLS (`FORCE ROW LEVEL SECURITY`) on every tenant table, bound per transaction with
   `set_config('app.tenant_id', …)`. Only the worker's cross-tenant listing and key lookup use the
   owner connection. Tested against real Postgres for every module.

## Run locally
```bash
pnpm install
cp .env.example apps/api/.env            # fill in secrets
pnpm --filter @autocomply/db exec prisma migrate deploy
pnpm --filter @autocomply/api dev        # API on :4000
pnpm --filter @autocomply/api worker     # background jobs (needs Redis)
pnpm --filter @autocomply/web dev        # dashboard on :3000
# Dev without ZATCA: ZATCA_OFFLINE=true, then attach the TEST certificate:
pnpm --filter @autocomply/api dev:onboard <tenantVatNumber>
# Or everything in containers:
docker compose -f infra/docker-compose.yml up --build
# Mobile: set extra.apiUrl in apps/mobile/app.json, then
pnpm --filter @autocomply/mobile start
```

## Tests
```bash
pnpm typecheck && pnpm test
# Include the PostgreSQL + RLS suites:
PGHOST=localhost PGUSER=postgres ./scripts/test-db.sh   # prints two export lines
export TEST_DATABASE_URL_OWNER=… TEST_DATABASE_URL_APP=…
pnpm test
```
140 tests: engines, ZATCA, AI, auth, payments, mobile client, and the full API suite on both the
in-memory store and real PostgreSQL with RLS (including concurrent invoice issuance and a BullMQ
job on a real Redis).

## Before production — must do
- **Validate the ZATCA output with the official SDK** (`fatoora -validate`) and run activation
  against the simulation portal with a real OTP. The XAdES signed-properties digest is
  whitespace-sensitive and must be confirmed with the SDK.
- Run a DAST scan (HawkScan / OWASP ZAP) against a staging deployment.
- Move `SECRETS_KEY` to KMS envelope encryption hosted in-Kingdom; set DB role passwords.
- Confirm Nitaqat thresholds per customer from Qiwa, and bank salary-file templates per bank.
- Verify the treaty-country list used for WHT savings hints against ZATCA's current list.
- Licences/agreements: SAMA (Open Banking, SADAD/SARIE, split payments), GOSI and MHRSD
  integrations. Until then the platform works from uploaded files and manual entries.
