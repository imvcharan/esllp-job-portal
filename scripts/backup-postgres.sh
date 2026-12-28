#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${BACKUP_GPG_RECIPIENT:?Set BACKUP_GPG_RECIPIENT to the backup recipient key ID}"
: "${BACKUP_RCLONE_REMOTE:?Set BACKUP_RCLONE_REMOTE to the configured offsite rclone remote}"
: "${BACKUP_RETENTION_DAYS:=35}"

if ! [[ "$BACKUP_RETENTION_DAYS" =~ ^[0-9]+$ ]] || [ "$BACKUP_RETENTION_DAYS" -lt 1 ]; then
  echo "BACKUP_RETENTION_DAYS must be a positive integer." >&2
  exit 2
fi

for command_name in docker gpg rclone; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Required backup command is unavailable: $command_name" >&2
    exit 2
  fi
done

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_file="$(mktemp "${TMPDIR:-/tmp}/esllp-postgres-${timestamp}.XXXXXX.gpg")"
trap 'rm -f "$backup_file"' EXIT

docker compose exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' |
  gpg --batch --yes --encrypt --recipient "$BACKUP_GPG_RECIPIENT" \
    --output "$backup_file"

remote_path="${BACKUP_RCLONE_REMOTE%/}/esllp-postgres/esllp-postgres-${timestamp}.dump.gpg"
rclone copyto "$backup_file" "$remote_path"
rclone delete "${BACKUP_RCLONE_REMOTE%/}/esllp-postgres" \
  --min-age "${BACKUP_RETENTION_DAYS}d" \
  --include 'esllp-postgres-*.dump.gpg'

echo "Encrypted PostgreSQL backup uploaded: $remote_path"
