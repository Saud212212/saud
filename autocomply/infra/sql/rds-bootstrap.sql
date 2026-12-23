-- One-time setup on a new Amazon RDS instance, run as the RDS master user (autocomply_admin) with
--   psql -v owner_pw=... -v app_pw=... -f rds-bootstrap.sql
-- Creates the two application roles without BYPASSRLS (see system-access.sql) and hands the
-- database to the owner role, which then runs the migrations.
-- إعداد أول مرة على RDS: إنشاء دوري التطبيق ونقل ملكية قاعدة البيانات.
\set ON_ERROR_STOP on
SELECT format('CREATE ROLE autocomply_owner LOGIN PASSWORD %L', :'owner_pw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'autocomply_owner') \gexec
SELECT format('CREATE ROLE autocomply_app LOGIN PASSWORD %L', :'app_pw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'autocomply_app') \gexec
-- Rotate passwords on re-run. / تحديث كلمات المرور عند إعادة التشغيل.
SELECT format('ALTER ROLE autocomply_owner PASSWORD %L', :'owner_pw') \gexec
SELECT format('ALTER ROLE autocomply_app PASSWORD %L', :'app_pw') \gexec
GRANT autocomply_owner TO CURRENT_USER;
ALTER DATABASE autocomply OWNER TO autocomply_owner;
REVOKE ALL ON DATABASE autocomply FROM PUBLIC;
GRANT CONNECT ON DATABASE autocomply TO autocomply_app;
