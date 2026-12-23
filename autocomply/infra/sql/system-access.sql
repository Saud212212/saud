-- Give the system role (autocomply_owner) explicit access through row-level security.
-- Locally the system role has BYPASSRLS; managed PostgreSQL (Amazon RDS) does not let the admin
-- user grant BYPASSRLS, so production relies on this policy instead. Idempotent: run it after every
-- `prisma migrate deploy` so new tenant tables get the policy too. The app role (autocomply_app)
-- stays bound to tenant_isolation.
-- منح دور النظام صلاحية صريحة عبر سياسات الصفوف بدل BYPASSRLS غير المتاح في RDS. يُشغَّل بعد كل ترحيل.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
      AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'system_access')
  LOOP
    EXECUTE format('CREATE POLICY system_access ON public.%I TO autocomply_owner USING (true) WITH CHECK (true)', t.relname);
  END LOOP;
END $$;
