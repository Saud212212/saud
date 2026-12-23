#!/bin/sh
# Writes infra/onprem/.env with generated secrets (run once). Never commit the .env file.
# يولّد ملف .env بأسرار عشوائية (مرة واحدة). لا تضف الملف إلى المستودع.
set -eu
cd "$(dirname "$0")"
if [ -f .env ]; then echo ".env already exists; not overwriting it." >&2; exit 1; fi
command -v openssl >/dev/null || { echo "openssl is required" >&2; exit 1; }
hex() { openssl rand -hex "$1"; }
umask 077
cat > .env <<ENV
# ---- Required: edit these / مطلوب: عدّل هذه القيم ----
DOMAIN=compliance.example.local
LICENSE_PLAN=ENTERPRISE
LICENSE_UNTIL=$(date -d '+1 year' +%F 2>/dev/null || date -v+1y +%F)
# internal | "/certs/fullchain.pem /certs/privkey.pem" | admin@example.sa
CADDY_TLS=internal

# ---- White-label (optional) / العلامة البيضاء (اختياري) ----
BRAND_NAME=
BRAND_COLOR=
BRAND_LOGO_URL=
BRAND_TAGLINE=
BRAND_SUPPORT_EMAIL=

# ---- Generated secrets: keep safe / أسرار مولّدة: احفظها بأمان ----
POSTGRES_PASSWORD=$(hex 24)
OWNER_DB_PASSWORD=$(hex 24)
APP_DB_PASSWORD=$(hex 24)
REDIS_PASSWORD=$(hex 24)
JWT_SECRET=$(hex 32)
SECRETS_KEY=$(openssl rand -base64 32)
OPS_API_TOKEN=$(hex 24)

# ---- Optional ----
# Payments off by default (contract licence). Set moyasar/tap/hyperpay and their keys to enable.
PAYMENT_PROVIDER=none
# Write-once invoice archive on an S3-compatible store with Object Lock (recommended):
ARCHIVE_BUCKET=
ARCHIVE_REGION=
ARCHIVE_ENDPOINT=
ARCHIVE_ACCESS_KEY=
ARCHIVE_SECRET_KEY=
# Assistant (any OpenAI-compatible endpoint, including one inside your network):
LLM_API_KEY=
LLM_BASE_URL=
BACKUP_DIR=./backups
BACKUP_HOUR=2
BACKUP_KEEP_DAYS=30
ENV
mkdir -p backups certs
echo "Wrote $(pwd)/.env — set DOMAIN, LICENSE_PLAN and LICENSE_UNTIL, then: docker compose up -d --build"
