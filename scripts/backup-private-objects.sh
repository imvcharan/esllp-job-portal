#!/usr/bin/env bash
set -euo pipefail

: "${PRIVATE_OBJECTS_SOURCE:?Set PRIVATE_OBJECTS_SOURCE to the configured private-bucket source remote}"
: "${PRIVATE_OBJECTS_BACKUP_REMOTE:?Set PRIVATE_OBJECTS_BACKUP_REMOTE to the configured encrypted backup remote}"
: "${PRIVATE_OBJECTS_RETENTION_DAYS:=35}"

if ! command -v rclone >/dev/null 2>&1; then
  echo "Required backup command is unavailable: rclone" >&2
  exit 2
fi
if ! [[ "$PRIVATE_OBJECTS_RETENTION_DAYS" =~ ^[0-9]+$ ]] || [ "$PRIVATE_OBJECTS_RETENTION_DAYS" -lt 1 ]; then
  echo "PRIVATE_OBJECTS_RETENTION_DAYS must be a positive integer." >&2
  exit 2
fi

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_root="${PRIVATE_OBJECTS_BACKUP_REMOTE%/}/esllp-private-objects"
destination="${backup_root}/${timestamp}"
rclone copy "$PRIVATE_OBJECTS_SOURCE" "$destination" --create-empty-src-dirs
rclone delete "$backup_root" \
  --min-age "${PRIVATE_OBJECTS_RETENTION_DAYS}d" \
  --include '**'
echo "Private-object backup copied to configured encrypted remote: $destination"
