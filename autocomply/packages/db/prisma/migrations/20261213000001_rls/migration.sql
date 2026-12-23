-- Row-Level Security: defence in depth for multi-tenancy.
-- The API connects as the non-owner role `autocomply_app`; every tenant-scoped transaction runs
--   SELECT set_config('app.tenant_id', '<uuid>', true)
-- and PostgreSQL itself refuses rows of any other tenant, even if application code has a bug.
-- أمان على مستوى الصف: قاعدة البيانات نفسها تمنع الوصول لبيانات منشأة أخرى.

CREATE OR REPLACE FUNCTION app_current_tenant() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['memberships','sessions','subscriptions','customers','egs_units','invoices',
                           'invoice_lines','payments','employees','audit_logs']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenants USING (id = app_current_tenant()) WITH CHECK (id = app_current_tenant());

-- Application role grants (role is created by infrastructure; skipped if absent, e.g. in CI).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'autocomply_app') THEN
    GRANT USAGE ON SCHEMA public TO autocomply_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO autocomply_app;
    -- Audit log is append-only for the application. / سجل التدقيق للإضافة فقط.
    REVOKE UPDATE, DELETE ON audit_logs FROM autocomply_app;
    -- Users and webhook ids are global (not tenant-scoped); the app may read users only via the
    -- privileged auth connection, so we revoke direct access here.
    REVOKE ALL ON users, webhook_events FROM autocomply_app;
  END IF;
END $$;
