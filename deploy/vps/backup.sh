#!/usr/bin/env bash
# Daily off-VPS backup for Self-Hosted Supabase Postgres + Storage objects.
# Schedule via root/deploy cron (e.g. `15 3 * * * /opt/ztrack/deploy/vps/backup.sh`).
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/ztrack}"
DB_CONTAINER="${DB_CONTAINER:-supabase-db}"
STORAGE_VOLUME_PATH="${STORAGE_VOLUME_PATH:-/opt/supabase/docker/volumes/storage}"
RCLONE_REMOTE="${RCLONE_REMOTE:-}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"

if [[ -z "${RCLONE_REMOTE}" ]]; then
  echo "RCLONE_REMOTE is required (e.g. b2:ztrack-backups or r2:ztrack-backups)." >&2
  exit 1
fi

STAMP="$(date -u +%Y-%m-%dT%H%M%SZ)"
mkdir -p "${BACKUP_DIR}"
DUMP_PATH="${BACKUP_DIR}/postgres-${STAMP}.dump.gz"

echo "[${STAMP}] Dumping Postgres from ${DB_CONTAINER}..."
docker exec "${DB_CONTAINER}" pg_dump -U postgres -Fc postgres | gzip -c > "${DUMP_PATH}"

echo "[${STAMP}] Uploading Postgres dump to ${RCLONE_REMOTE}/db/..."
rclone copyto "${DUMP_PATH}" "${RCLONE_REMOTE}/db/postgres-${STAMP}.dump.gz"

if [[ -d "${STORAGE_VOLUME_PATH}" ]]; then
  echo "[${STAMP}] Syncing Storage volume ${STORAGE_VOLUME_PATH} to ${RCLONE_REMOTE}/storage/..."
  rclone sync "${STORAGE_VOLUME_PATH}" "${RCLONE_REMOTE}/storage" --transfers 8 --fast-list
fi

find "${BACKUP_DIR}" -type f -name 'postgres-*.dump.gz' -mtime "+${RETENTION_DAYS}" -delete
echo "[${STAMP}] Backup complete."
