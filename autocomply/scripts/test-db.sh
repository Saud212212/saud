#!/usr/bin/env bash
# Recreate a local test database, apply every migration in order, and print the two
# connection strings the PostgreSQL test suites need.
# إعادة إنشاء قاعدة بيانات الاختبار وتطبيق كل الترحيلات بالترتيب.
#
# Usage: PGHOST=/tmp PGPORT=5433 PGUSER=postgres ./scripts/test-db.sh
#        then export the two printed variables and run `pnpm test`.
set -euo pipefail
DB="${TEST_DB_NAME:-autocomply_test}"
APP_PASS="${TEST_APP_PASSWORD:-app_test_pw}"
OWNER_PASS="${TEST_OWNER_PASSWORD:-owner_test_pw}"
# TEST_OWNER_BYPASSRLS=0 mimics Amazon RDS: no BYPASSRLS, access through infra/sql/system-access.sql.
BYPASS="${TEST_OWNER_BYPASSRLS:-1}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"

psql -v ON_ERROR_STOP=1 -q <<SQL
DROP DATABASE IF EXISTS ${DB};
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'autocomply_owner') THEN
    CREATE ROLE autocomply_owner LOGIN BYPASSRLS PASSWORD '${OWNER_PASS}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'autocomply_app') THEN
    CREATE ROLE autocomply_app LOGIN PASSWORD '${APP_PASS}';
  END IF;
END \$\$;
CREATE DATABASE ${DB} OWNER autocomply_owner;
SQL

if [[ "$BYPASS" == "0" ]]; then psql -q -c "ALTER ROLE autocomply_owner NOBYPASSRLS"; else psql -q -c "ALTER ROLE autocomply_owner BYPASSRLS"; fi

for dir in "$HERE"/packages/db/prisma/migrations/*/; do
  PGUSER=autocomply_owner PGPASSWORD="$OWNER_PASS" psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$dir/migration.sql"
done
PGUSER=autocomply_owner PGPASSWORD="$OWNER_PASS" psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$HERE/infra/sql/system-access.sql"

HOST="${PGHOST:-localhost}"; PORT="${PGPORT:-5432}"
enc_host=$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$HOST")
if [[ "$HOST" == /* ]]; then
  echo "export TEST_DATABASE_URL_OWNER=postgresql://autocomply_owner:${OWNER_PASS}@localhost:${PORT}/${DB}?host=${enc_host}"
  echo "export TEST_DATABASE_URL_APP=postgresql://autocomply_app:${APP_PASS}@localhost:${PORT}/${DB}?host=${enc_host}"
else
  echo "export TEST_DATABASE_URL_OWNER=postgresql://autocomply_owner:${OWNER_PASS}@${HOST}:${PORT}/${DB}"
  echo "export TEST_DATABASE_URL_APP=postgresql://autocomply_app:${APP_PASS}@${HOST}:${PORT}/${DB}"
fi
