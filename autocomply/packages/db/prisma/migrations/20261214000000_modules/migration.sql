-- AutoComply modules: tax (purchases, WHT), HR (payroll, GOSI fields), licences, banking, settings.
-- وحدات المنصة: المشتريات والاستقطاع والرواتب والتراخيص والحركات البنكية والإعدادات.

CREATE TYPE "PurchaseType" AS ENUM ('DOMESTIC', 'IMPORT_CUSTOMS', 'IMPORT_REVERSE_CHARGE');
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'APPROVED', 'PAID');
CREATE TYPE "LicenseType" AS ENUM ('COMMERCIAL_REGISTRATION', 'CHAMBER', 'MUNICIPALITY', 'CIVIL_DEFENSE', 'IQAMA', 'WORK_PERMIT', 'OTHER');

ALTER TABLE "egs_units" ADD COLUMN "complianceRequestId" TEXT;
ALTER TABLE "invoices" ADD COLUMN "retryCount" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "lastRetryAt" TIMESTAMP(3);
CREATE INDEX "invoices_status_issuedAt_idx" ON "invoices"("status", "issuedAt");

ALTER TABLE "employees"
  ADD COLUMN "otherAllowances" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "iban" VARCHAR(34),
  ADD COLUMN "jobTitle" TEXT,
  ADD COLUMN "gosiRegisteredWage" BIGINT,
  ADD COLUMN "gosiFirstRegisteredAt" TIMESTAMP(3),
  ADD COLUMN "gosiHadPriorContribution" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "gccNational" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "disabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "ftePct" INTEGER NOT NULL DEFAULT 100,
  ADD COLUMN "workPermitExpiry" TIMESTAMP(3),
  ADD COLUMN "contractEndDate" TIMESTAMP(3);

CREATE TABLE "tenant_settings" (
    "tenantId" UUID NOT NULL,
    "vatFrequency" TEXT NOT NULL DEFAULT 'QUARTERLY',
    "zakatCalendar" TEXT NOT NULL DEFAULT 'GREGORIAN',
    "nitaqatThresholds" JSONB,
    "nitaqatActivity" TEXT,
    "salaryDueDay" INTEGER NOT NULL DEFAULT 1,
    "molEstablishmentId" TEXT,
    "alertWebhookUrl" TEXT,
    "bankOpeningBalance" BIGINT NOT NULL DEFAULT 0,
    "bankBalanceAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tenant_settings_pkey" PRIMARY KEY ("tenantId")
);

CREATE TABLE "purchases" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "supplierName" TEXT NOT NULL,
    "supplierVatNumber" VARCHAR(15),
    "invoiceNumber" TEXT,
    "issueDate" TIMESTAMP(3) NOT NULL,
    "type" "PurchaseType" NOT NULL DEFAULT 'DOMESTIC',
    "category" "VatCategory" NOT NULL DEFAULT 'S',
    "netAmount" BIGINT NOT NULL,
    "vatAmount" BIGINT NOT NULL,
    "deductible" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "purchases_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "purchases_tenantId_issueDate_idx" ON "purchases"("tenantId", "issueDate");

CREATE TABLE "payroll_runs" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "period" VARCHAR(7) NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "payroll_runs_tenantId_period_key" ON "payroll_runs"("tenantId", "period");

CREATE TABLE "payroll_items" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "idNumber" TEXT NOT NULL,
    "iban" TEXT NOT NULL,
    "basic" BIGINT NOT NULL,
    "housing" BIGINT NOT NULL,
    "otherAllowances" BIGINT NOT NULL,
    "deductions" BIGINT NOT NULL,
    "net" BIGINT NOT NULL,
    CONSTRAINT "payroll_items_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "payroll_items_runId_idx" ON "payroll_items"("runId");

CREATE TABLE "licenses" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "type" "LicenseType" NOT NULL,
    "name" TEXT NOT NULL,
    "number" TEXT,
    "issuer" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "licenses_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "licenses_tenantId_expiresAt_idx" ON "licenses"("tenantId", "expiresAt");

CREATE TABLE "wht_payments" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "payeeName" TEXT NOT NULL,
    "country" VARCHAR(2) NOT NULL,
    "type" TEXT NOT NULL,
    "relatedParty" BOOLEAN NOT NULL DEFAULT false,
    "treatyRateBp" INTEGER,
    "amount" BIGINT NOT NULL,
    "tax" BIGINT NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "wht_payments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "wht_payments_tenantId_paidAt_idx" ON "wht_payments"("tenantId", "paidAt");

CREATE TABLE "bank_transactions" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "bookedAt" TIMESTAMP(3) NOT NULL,
    "amount" BIGINT NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "externalId" TEXT NOT NULL,
    "matchedInvoiceId" UUID,
    "source" TEXT NOT NULL DEFAULT 'IMPORT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bank_transactions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "bank_transactions_tenantId_externalId_key" ON "bank_transactions"("tenantId", "externalId");
CREATE INDEX "bank_transactions_tenantId_bookedAt_idx" ON "bank_transactions"("tenantId", "bookedAt");

ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_runId_fkey" FOREIGN KEY ("runId") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "wht_payments" ADD CONSTRAINT "wht_payments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security on every new tenant table (same policy as 0001_rls). / سياسات العزل للجداول الجديدة.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tenant_settings','purchases','payroll_runs','payroll_items','licenses','wht_payments','bank_transactions']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'autocomply_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_settings, purchases, payroll_runs, payroll_items, licenses, wht_payments, bank_transactions TO autocomply_app;
  END IF;
END $$;
