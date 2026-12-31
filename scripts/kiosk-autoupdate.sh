#!/usr/bin/env bash
set -euo pipefail

# Automated updater for Linux x86_64 OpenSkyLight kiosks.
# Fetches the latest matching GitHub Release tarball + SHA-256 checksum,
# swaps /opt/openskylight-current atomically, restarts the kiosk service,
# verifies last-healthy-boot.json, and rolls back automatically on failure.

ENV_FILE="${OPENSKYLIGHT_UPDATER_ENV:-/etc/openskylight-updater.env}"
if [[ -f "$ENV_FILE" ]]; then
  # shellcheck source=/dev/null
  source "$ENV_FILE"
fi

GITHUB_REPO="${GITHUB_REPO:-}"
CHANNEL="${CHANNEL:-stable}"
GITHUB_API_BASE="${GITHUB_API_BASE:-https://api.github.com}"
GITHUB_TOKEN="${GITHUB_TOKEN:-}"
INSTALL_ROOT="${INSTALL_ROOT:-/opt/openskylight}"
RELEASES_DIR="${RELEASES_DIR:-${INSTALL_ROOT}-releases}"
CURRENT_LINK="${CURRENT_LINK:-${INSTALL_ROOT}-current}"
PREV_LINK="${PREV_LINK:-${INSTALL_ROOT}-prev}"
STATE_DIR="${STATE_DIR:-/var/lib/openskylight-updater}"
KIOSK_USER="${KIOSK_USER:-$(id -un)}"
KIOSK_SERVICE="${KIOSK_SERVICE:-openskylight.service}"
SERVICE_SCOPE="${SERVICE_SCOPE:-user}"
HEALTH_WAIT_SECONDS="${HEALTH_WAIT_SECONDS:-45}"
STABILITY_SECONDS="${STABILITY_SECONDS:-5}"
LOCK_FILE="${LOCK_FILE:-${STATE_DIR}/updater.lock}"
SYSTEMCTL_CMD="${SYSTEMCTL_CMD:-systemctl}"
SKIP_CHOWN="${SKIP_CHOWN:-0}"
ASSET_NAME="${ASSET_NAME:-openskylight-linux-x64.tar.gz}"
SHA_NAME="${SHA_NAME:-${ASSET_NAME}.sha256}"
STAGE_ONLY="${STAGE_ONLY:-0}"

BOOT_MARKER_CANDIDATES=()
if [[ -n "${BOOT_MARKER_PATH:-}" ]]; then
  BOOT_MARKER_CANDIDATES+=("$BOOT_MARKER_PATH")
else
  KIOSK_HOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6 || true)"
  if [[ -z "$KIOSK_HOME" ]]; then
    KIOSK_HOME="/home/${KIOSK_USER}"
  fi
  BOOT_MARKER_CANDIDATES+=(
    "${KIOSK_HOME}/.config/openskylight/last-healthy-boot.json"
    "${KIOSK_HOME}/.config/OpenSkyLight/last-healthy-boot.json"
    "${KIOSK_HOME}/.config/Electron/last-healthy-boot.json"
  )
fi

run_systemctl() {
  if [[ "$SERVICE_SCOPE" == "user" ]]; then
    "$SYSTEMCTL_CMD" --user -M "${KIOSK_USER}@" "$@"
  else
    "$SYSTEMCTL_CMD" "$@"
  fi
}

log() {
  printf '[openskylight-autoupdate %s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

if [[ -z "$GITHUB_REPO" ]]; then
  log "ERROR: GITHUB_REPO is required (format: owner/repo)"
  exit 1
fi

if [[ "$CHANNEL" != "stable" && "$CHANNEL" != "beta" ]]; then
  log "ERROR: CHANNEL must be 'stable' or 'beta' (got '$CHANNEL')"
  exit 1
fi

if [[ "$SERVICE_SCOPE" != "user" && "$SERVICE_SCOPE" != "system" ]]; then
  log "ERROR: SERVICE_SCOPE must be 'user' or 'system' (got '$SERVICE_SCOPE')"
  exit 1
fi

mkdir -p "$RELEASES_DIR" "$STATE_DIR" "$(dirname "$LOCK_FILE")"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  log "Another updater run is already holding lock $LOCK_FILE; exiting."
  exit 0
fi

curl_args=(-fsSL -H "Accept: application/vnd.github+json" -H "User-Agent: OpenSkyLight-KioskUpdater")
if [[ -n "$GITHUB_TOKEN" ]]; then
  curl_args+=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
fi

if [[ "$CHANNEL" == "stable" ]]; then
  API_URL="${GITHUB_API_BASE%/}/repos/${GITHUB_REPO}/releases/latest"
else
  API_URL="${GITHUB_API_BASE%/}/repos/${GITHUB_REPO}/releases?per_page=10"
fi

log "Checking ${GITHUB_REPO} (${CHANNEL} channel)..."
RELEASE_JSON="$(curl "${curl_args[@]}" "$API_URL")"

PARSE_PY='
import json, sys

channel, asset_name, sha_name = sys.argv[1], sys.argv[2], sys.argv[3]
data = json.load(sys.stdin)

if isinstance(data, dict):
    candidates = [data]
elif isinstance(data, list):
    candidates = data
else:
    sys.exit(2)

chosen = None
for rel in candidates:
    if not isinstance(rel, dict):
        continue
    if rel.get("draft"):
        continue
    if channel == "stable" and rel.get("prerelease"):
        continue
    chosen = rel
    break

if not chosen:
    print("NO_RELEASE")
    sys.exit(0)

tag = str(chosen.get("tag_name") or "").strip()
version = tag[1:] if tag.lower().startswith("v") else tag
assets = chosen.get("assets") or []
tar_url = ""
sha_url = ""
for a in assets:
    name = str(a.get("name") or "")
    url = str(a.get("browser_download_url") or "")
    if name == asset_name:
        tar_url = url
    elif name == sha_name:
        sha_url = url

if not version or not tar_url or not sha_url:
    print(f"MISSING_ASSETS\t{version}\t{tar_url}\t{sha_url}")
    sys.exit(0)

print(f"OK\t{version}\t{tar_url}\t{sha_url}")
'

PARSED="$(python3 -c "$PARSE_PY" "$CHANNEL" "$ASSET_NAME" "$SHA_NAME" <<<"$RELEASE_JSON")"

IFS=$'\t' read -r STATUS VERSION TAR_URL SHA_URL <<<"$PARSED"

if [[ "$STATUS" == "NO_RELEASE" ]]; then
  log "No matching release found for channel '$CHANNEL'."
  exit 0
fi

if [[ "$STATUS" != "OK" ]]; then
  log "ERROR: Release for version '${VERSION:-unknown}' is missing required assets (${ASSET_NAME} / ${SHA_NAME})."
  exit 1
fi

if [[ ! "$VERSION" =~ ^[0-9A-Za-z._-]+$ ]]; then
  log "ERROR: Refusing unsafe version string '$VERSION'."
  exit 1
fi

FAILED_FILE="${STATE_DIR}/failed-versions"
if [[ -f "$FAILED_FILE" ]] && grep -Fxq "$VERSION" "$FAILED_FILE"; then
  log "Skipping version $VERSION because it previously failed health checks."
  exit 0
fi

OLD_TARGET=""
if [[ -L "$CURRENT_LINK" || -e "$CURRENT_LINK" ]]; then
  OLD_TARGET="$(readlink -f "$CURRENT_LINK" || true)"
fi

if [[ -n "$OLD_TARGET" && "$(basename "$OLD_TARGET")" == "$VERSION" ]]; then
  log "Already running version $VERSION."
  exit 0
fi

TMP_DIR="$(mktemp -d "${RELEASES_DIR}/.download-XXXXXX")"
EXTRACT_DIR="${RELEASES_DIR}/.${VERSION}.extracting-$$"
NEW_DIR="${RELEASES_DIR}/${VERSION}"
cleanup() {
  rm -rf "$TMP_DIR" "$EXTRACT_DIR"
}
trap cleanup EXIT

dl_args=(-fsSL -H "User-Agent: OpenSkyLight-KioskUpdater")
if [[ -n "$GITHUB_TOKEN" ]]; then
  dl_args+=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
fi

log "Downloading $VERSION ($ASSET_NAME and checksum)..."
curl "${dl_args[@]}" -o "${TMP_DIR}/${ASSET_NAME}" "$TAR_URL"
curl "${dl_args[@]}" -o "${TMP_DIR}/${SHA_NAME}" "$SHA_URL"

log "Verifying SHA-256 checksum..."
if ! (cd "$TMP_DIR" && sha256sum -c "$SHA_NAME"); then
  log "ERROR: SHA-256 verification failed for version $VERSION; aborting without changes."
  exit 1
fi

log "Extracting $VERSION..."
mkdir -p "$EXTRACT_DIR"
tar -xzf "${TMP_DIR}/${ASSET_NAME}" -C "$EXTRACT_DIR"

if [[ ! -x "${EXTRACT_DIR}/openskylight" ]]; then
  log "ERROR: Extracted archive for $VERSION does not contain executable 'openskylight'."
  exit 1
fi

if [[ "$SKIP_CHOWN" != "1" ]]; then
  chown -R "${KIOSK_USER}:${KIOSK_USER}" "$EXTRACT_DIR"
  if [[ -f "${EXTRACT_DIR}/chrome-sandbox" ]]; then
    chown root:root "${EXTRACT_DIR}/chrome-sandbox"
    chmod 4755 "${EXTRACT_DIR}/chrome-sandbox"
  fi
fi

if [[ -d "$NEW_DIR" ]]; then
  rm -rf "$NEW_DIR"
fi
mv "$EXTRACT_DIR" "$NEW_DIR"

atomic_symlink() {
  local target="$1"
  local link_path="$2"
  local tmp_link="${link_path}.tmp-$$"
  ln -sfn "$target" "$tmp_link"
  mv -Tf "$tmp_link" "$link_path"
}

NEW_REAL="$(readlink -f "$NEW_DIR")"
if [[ -n "$OLD_TARGET" && -d "$OLD_TARGET" && "$OLD_TARGET" != "$NEW_REAL" ]]; then
  atomic_symlink "$OLD_TARGET" "$PREV_LINK"
fi
atomic_symlink "$NEW_DIR" "$CURRENT_LINK"

prune_old_releases() {
  local prev_real=""
  if [[ -L "$PREV_LINK" ]]; then
    prev_real="$(readlink -f "$PREV_LINK" || true)"
  fi
  local entry base entry_real
  for entry in "$RELEASES_DIR"/*; do
    [[ -d "$entry" ]] || continue
    base="$(basename "$entry")"
    [[ "$base" == .* ]] && continue
    entry_real="$(readlink -f "$entry")"
    if [[ "$entry_real" != "$NEW_REAL" && "$entry_real" != "$prev_real" ]]; then
      log "Pruning old release directory: $base"
      rm -rf "$entry"
    fi
  done
}

if [[ "$STAGE_ONLY" == "1" ]]; then
  printf '%s\n' "$VERSION" >"${STATE_DIR}/current-version"
  prune_old_releases
  log "Staged version $VERSION at $CURRENT_LINK (STAGE_ONLY=1; skipped service restart and health check)."
  exit 0
fi

RESTART_EPOCH="$(date +%s)"
log "Swapped current release to $VERSION; restarting $KIOSK_SERVICE..."

rollback() {
  local reason="$1"
  log "ERROR: $reason"
  touch "$FAILED_FILE"
  if ! grep -Fxq "$VERSION" "$FAILED_FILE"; then
    printf '%s\n' "$VERSION" >>"$FAILED_FILE"
  fi
  if [[ -n "$OLD_TARGET" && -d "$OLD_TARGET" ]]; then
    log "Rolling back $CURRENT_LINK to $OLD_TARGET..."
    atomic_symlink "$OLD_TARGET" "$CURRENT_LINK"
    run_systemctl restart "$KIOSK_SERVICE" || true
  else
    log "No previous release available to roll back to; removing $CURRENT_LINK."
    rm -f "$CURRENT_LINK"
  fi
  rm -rf "$NEW_DIR"
  exit 1
}

if ! run_systemctl restart "$KIOSK_SERVICE"; then
  rollback "Failed to restart $KIOSK_SERVICE for version $VERSION"
fi

check_boot_marker() {
  local candidate
  for candidate in "${BOOT_MARKER_CANDIDATES[@]}"; do
    [[ -f "$candidate" ]] || continue
    if python3 - "$candidate" "$VERSION" "$RESTART_EPOCH" <<'PY'
import datetime, json, sys

path, expected_ver, restart_epoch = sys.argv[1], sys.argv[2], float(sys.argv[3])
try:
    with open(path, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    if str(data.get("version") or "") != expected_ver:
        sys.exit(1)
    booted_str = str(data.get("bootedAt") or "")
    if not booted_str:
        sys.exit(1)
    dt = datetime.datetime.fromisoformat(booted_str.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=datetime.timezone.utc)
    if dt.timestamp() < restart_epoch - 2:
        sys.exit(1)
except Exception:
    sys.exit(1)
sys.exit(0)
PY
    then
      return 0
    fi
  done
  return 1
}

DEADLINE=$((RESTART_EPOCH + HEALTH_WAIT_SECONDS))
HEALTHY=0
while (( $(date +%s) <= DEADLINE )); do
  if run_systemctl is-active --quiet "$KIOSK_SERVICE" && check_boot_marker; then
    HEALTHY=1
    break
  fi
  sleep 1
done

if [[ "$HEALTHY" != "1" ]]; then
  rollback "Health check timed out after ${HEALTH_WAIT_SECONDS}s for version $VERSION"
fi

if (( STABILITY_SECONDS > 0 )); then
  sleep "$STABILITY_SECONDS"
  if ! run_systemctl is-active --quiet "$KIOSK_SERVICE"; then
    rollback "Service $KIOSK_SERVICE exited during stability window for version $VERSION"
  fi
fi

printf '%s\n' "$VERSION" >"${STATE_DIR}/current-version"

prune_old_releases

log "Successfully updated kiosk to version $VERSION."
exit 0
