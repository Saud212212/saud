#!/bin/sh
# First start of the database only: create the two application roles (no BYPASSRLS; the owner
# role reads across tenants through the system_access policies that migrations install).
# أول تشغيل فقط: إنشاء دوري التطبيق بكلمات المرور من ملف .env.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname autocomply \
  -v owner_pw="$OWNER_DB_PASSWORD" -v app_pw="$APP_DB_PASSWORD" -f /sql/rds-bootstrap.sql
