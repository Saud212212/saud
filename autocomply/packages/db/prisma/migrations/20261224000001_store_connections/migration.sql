-- E-commerce connectors (Salla, Zid). / ربط المتاجر الإلكترونية.
CREATE TABLE "store_connections" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "platform" VARCHAR(16) NOT NULL,
    "name" TEXT NOT NULL,
    "externalStoreId" TEXT,
    "secretEnc" TEXT NOT NULL,
    "lastEventAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "store_connections_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "store_connections_tenantId_idx" ON "store_connections"("tenantId");
ALTER TABLE "store_connections" ADD CONSTRAINT "store_connections_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "store_orders" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "connectionId" UUID NOT NULL,
    "externalOrderId" TEXT NOT NULL,
    "orderNumber" TEXT,
    "status" VARCHAR(16) NOT NULL,
    "reason" TEXT,
    "invoiceId" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "store_orders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "store_orders_connectionId_externalOrderId_key" ON "store_orders"("connectionId", "externalOrderId");
CREATE INDEX "store_orders_tenantId_createdAt_idx" ON "store_orders"("tenantId", "createdAt");
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "store_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE store_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_connections FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON store_connections USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant());
ALTER TABLE store_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON store_orders USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'autocomply_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON store_connections, store_orders TO autocomply_app;
  END IF;
END $$;
