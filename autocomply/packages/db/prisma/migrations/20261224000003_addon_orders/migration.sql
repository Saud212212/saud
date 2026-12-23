-- Add-on purchases (consulting, reports, courses). / مشتريات الخدمات الإضافية.
CREATE TABLE "addon_orders" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID,
    "product" VARCHAR(16) NOT NULL,
    "sku" VARCHAR(40) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" BIGINT NOT NULL,
    "amount" BIGINT NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "details" JSONB NOT NULL,
    "result" JSONB,
    "opsNote" TEXT,
    "providerPaymentId" TEXT,
    "paidAt" TIMESTAMP(3),
    "fulfilledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "addon_orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "addon_orders_quantity_check" CHECK ("quantity" > 0 AND "amount" > 0)
);
CREATE INDEX "addon_orders_tenantId_createdAt_idx" ON "addon_orders"("tenantId", "createdAt");
CREATE INDEX "addon_orders_status_product_idx" ON "addon_orders"("status", "product");
ALTER TABLE "addon_orders" ADD CONSTRAINT "addon_orders_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE addon_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE addon_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON addon_orders USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'autocomply_app') THEN
    GRANT SELECT, INSERT, UPDATE ON addon_orders TO autocomply_app;
  END IF;
END $$;
