#!/usr/bin/env bash
set -euo pipefail

# Nightly SQLite backup for an OpenSkyLight kiosk with rolling retention.
# Uses SQLite's online backup API so it is safe while OpenSkyLight is running.

KIOSK_USER="${KIOSK_USER:-$(id -un)}"
KEEP_COUNT="${KEEP_COUNT:-${RETENTION_DAYS:-7}}"

if [[ -z "${KIOSK_HOME:-}" ]]; then
  KIOSK_HOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6 || true)"
  if [[ -z "$KIOSK_HOME" ]]; then
    KIOSK_HOME="/home/${KIOSK_USER}"
  fi
fi

if [[ -z "${DATA_DIR:-}" ]]; then
  if [[ -f "${KIOSK_HOME}/.config/openskylight/openskylight.db" ]]; then
    DATA_DIR="${KIOSK_HOME}/.config/openskylight"
  elif [[ -f "${KIOSK_HOME}/.config/OpenSkyLight/openskylight.db" ]]; then
    DATA_DIR="${KIOSK_HOME}/.config/OpenSkyLight"
  else
    DATA_DIR="${KIOSK_HOME}/.config/Electron"
  fi
fi

BACKUP_DIR="${BACKUP_DIR:-${KIOSK_HOME}/.local/share/openskylight-backups}"
DB_PATH="${DATA_DIR}/openskylight.db"

log() {
  printf '[openskylight-backup %s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

if [[ ! "$KEEP_COUNT" =~ ^[0-9]+$ || "$KEEP_COUNT" -lt 1 ]]; then
  log "ERROR: KEEP_COUNT must be a positive integer (got '$KEEP_COUNT')."
  exit 1
fi

if [[ ! -f "$DB_PATH" ]]; then
  log "No database found at $DB_PATH; skipping backup."
  exit 0
fi

mkdir -p "$BACKUP_DIR"

STAMP="$(date -u +%Y%m%d-%H%M%S)"
UNIQUE_SUFFIX="${STAMP}-$$"
TMP_DB="${BACKUP_DIR}/.tmp-${UNIQUE_SUFFIX}.db"
TMP_GZ="${BACKUP_DIR}/.tmp-${UNIQUE_SUFFIX}.db.gz"
DEST_GZ="${BACKUP_DIR}/openskylight-${STAMP}.db.gz"
if [[ -e "$DEST_GZ" ]]; then
  DEST_GZ="${BACKUP_DIR}/openskylight-${STAMP}-$$.db.gz"
fi

cleanup() {
  rm -f "$TMP_DB" "$TMP_GZ"
}
trap cleanup EXIT

if command -v sqlite3 >/dev/null 2>&1; then
  sqlite3 "$DB_PATH" ".timeout 5000" ".backup '${TMP_DB}'"
else
  python3 - "$DB_PATH" "$TMP_DB" <<'PY'
import sqlite3, sys

src_path, dst_path = sys.argv[1], sys.argv[2]
src = sqlite3.connect(src_path, timeout=5.0)
dst = sqlite3.connect(dst_path)
try:
    with dst:
        src.backup(dst)
finally:
    dst.close()
    src.close()
PY
fi

gzip -9 -c "$TMP_DB" >"$TMP_GZ"
mv "$TMP_GZ" "$DEST_GZ"
rm -f "$TMP_DB"

log "Saved backup: $DEST_GZ"

# Prune older backups, keeping the newest KEEP_COUNT archives.
python3 - "$BACKUP_DIR" "$KEEP_COUNT" <<'PY'
import glob, os, sys

backup_dir, keep = sys.argv[1], int(sys.argv[2])
files = sorted(
    glob.glob(os.path.join(backup_dir, "openskylight-*.db.gz")),
    key=lambda p: (os.path.getmtime(p), os.path.basename(p)),
    reverse=True,
)
for old in files[keep:]:
    os.remove(old)
    print(f"[openskylight-backup] Pruned old backup: {os.path.basename(old)}")
PY
