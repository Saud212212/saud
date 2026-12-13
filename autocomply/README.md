# AutoComply.sa — منصة أتمتة الامتثال للمنشآت السعودية

Monorepo (Turborepo + pnpm) for the AutoComply compliance-automation SaaS.
**Status: foundation / MVP core.** Covers steps 1–6 of the build plan: monorepo, multi-tenant
schema, auth + subscriptions, ZATCA Phase 2 e-invoicing engine, payments, and the dashboard.

## Layout

| Path | What it is |
|---|---|
| `packages/compliance-core` | Money in integer halalas, VAT 15% (line rounding, category breakdown), GOSI, end-of-service (Labor Law Art. 84/85), zakat estimate, filing deadlines & reminders (15/7/3/1 days) |
| `packages/zatca` | Fatoora Phase 2: UBL 2.1 XML, invoice hash, ICV/PIH chain, ECDSA secp256k1 + XAdES signature, QR TLV tags 1–9, CSR config, API client (compliance / reporting / clearance) |
| `packages/auth` | scrypt passwords, HS256 access JWT, RBAC (Owner/Admin/Accountant/HR/Viewer), plans & entitlements |
| `packages/payments` | Provider port, Moyasar adapter (hosted checkout → PCI SAQ-A scope), webhook auth, auto-reconciliation, 0.5% fee |
| `packages/db` | Prisma 7 schema (multi-tenant), migrations incl. PostgreSQL Row-Level Security |
| `apps/api` | Fastify 5 API: signup/login/refresh rotation, invoices, payment links, webhooks, dashboard, calculators, ZATCA onboarding |
| `apps/web` | Next.js 16 RTL Arabic dashboard (BFF: tokens only in httpOnly cookies) |

## Multi-tenancy (two layers)
1. Every repository method takes `tenantId` from the verified JWT only — never from the body.
2. PostgreSQL RLS (`FORCE ROW LEVEL SECURITY`) on every tenant table; the API's app role is
   bound per transaction with `set_config('app.tenant_id', …)`. A bug in app code still can't
   read another tenant's rows (tested against real Postgres). `audit_logs` is append-only.

## Run locally
```bash
pnpm install
cp .env.example .env          # fill in secrets
pnpm --filter @autocomply/db exec prisma migrate deploy
pnpm --filter @autocomply/api dev
pnpm --filter @autocomply/web dev
# Dev without real ZATCA: ZATCA_OFFLINE=true, then attach the TEST certificate:
pnpm --filter @autocomply/api dev:onboard <tenantVatNumber>
```

## Tests
```bash
pnpm test                         # unit + API integration (in-memory store)
# Against PostgreSQL with RLS (owner role needs BYPASSRLS; app role = autocomply_app):
TEST_DATABASE_URL_OWNER=... TEST_DATABASE_URL_APP=... pnpm test
```

## Before production — must do
- **Validate the ZATCA output with the official SDK** (`fatoora -validate`) and pass the
  compliance-check API with the 6 sample documents. The signer emits canonical XML by
  construction; the XAdES signed-properties digest is whitespace-sensitive and must be
  confirmed against the SDK.
- Production CSID activation endpoint + compliance sample run (client method exists).
- Retry worker (BullMQ) for `PENDING_RETRY` invoices — simplified invoices must be reported within 24h.
- Move `SECRETS_KEY` to AWS KMS (Saudi region) envelope encryption.
- GOSI rate tables: legacy table implemented; add the 2024 Social Insurance Law phased rates for new entrants and verify with GOSI.
- Not built yet: Nitaqat, WPS (SIF), Open Banking, licensing tracker, AI/OCR, mobile app.
