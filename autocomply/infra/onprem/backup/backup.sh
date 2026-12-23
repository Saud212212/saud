#!/bin/sh
# Nightly database backup (custom format, restorable with pg_restore) at BACKUP_HOUR (Riyadh),
# keeping BACKUP_KEEP_DAYS days. Copy /backups off the server (another site or tape).
# نسخة احتياطية ليلية لقاعدة البيانات مع حذف النسخ الأقدم من المدة المحددة.
set -eu
: "${BACKUP_HOUR:=2}" "${BACKUP_KEEP_DAYS:=30}"
echo "backup: daily at ${BACKUP_HOUR}:00, keeping ${BACKUP_KEEP_DAYS} days"
last=""
while true; do
  today=$(date +%F)
  hour=$(date +%H | sed 's/^0//')
  if [ "${hour:-0}" -ge "$BACKUP_HOUR" ] && [ "$last" != "$today" ]; then
    file="/backups/autocomply-$(date +%F-%H%M).dump"
    if pg_dump --format=custom --file="$file.partial" && mv "$file.partial" "$file"; then
      echo "backup: wrote $file ($(du -h "$file" | cut -f1))"
      last="$today"
      find /backups -name 'autocomply-*.dump' -mtime +"$BACKUP_KEEP_DAYS" -print -delete
    else
      rm -f "$file.partial"
      echo "backup: FAILED, retrying in 10 minutes" >&2
    fi
  fi
  sleep 600
done
