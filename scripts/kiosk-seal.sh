#!/usr/bin/env bash
set -euo pipefail

# Generalizes a golden OpenSkyLight kiosk laptop right before capturing a
# Clonezilla disk image. Strips machine-unique IDs, SSH host keys, Tailscale
# state, Wi-Fi credentials, and user databases/history while PRESERVING
# pre-installed extension bundles under <userData>/extensions/.

if [[ "${KIOSK_SEAL_WIFI_ONLY:-0}" != "1" && "$(id -u)" -ne 0 ]]; then
  echo "ERROR: Please run this script as root (sudo)." >&2
  exit 1
fi

CONFIRM=0
POWEROFF=0
KIOSK_USER="dietpi"
KEEP_WIFI=0
KEEP_WIFI_FILTER=""
NM_CONNECTIONS_DIR="${NM_CONNECTIONS_DIR:-/etc/NetworkManager/system-connections}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --yes)
      CONFIRM=1
      shift
      ;;
    --user)
      KIOSK_USER="$2"
      shift 2
      ;;
    --keep-wifi)
      KEEP_WIFI=1
      if [[ $# -ge 2 && "${2}" != -* ]]; then
        KEEP_WIFI_FILTER="$2"
        shift 2
      else
        shift
      fi
      ;;
    --keep-wifi=*)
      KEEP_WIFI=1
      KEEP_WIFI_FILTER="${1#--keep-wifi=}"
      shift
      ;;
    --poweroff)
      POWEROFF=1
      shift
      ;;
    -h|--help)
      cat <<'EOF'
Usage: sudo bash scripts/kiosk-seal.sh --yes [options]

Options:
  --yes                   Confirm you want to strip machine state for imaging (required)
  --user <username>       Kiosk username (default: dietpi)
  --keep-wifi [csv]       Preserve all saved Wi-Fi profiles (or only comma-separated names)
                          and strip hardware-specific MAC/BSSID fields for safe cloning
  --poweroff              Power off immediately after sealing
EOF
      exit 0
      ;;
    *)
      echo "ERROR: Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ "$CONFIRM" -ne 1 ]]; then
  echo "ERROR: Pass --yes to confirm sealing this laptop for cloning." >&2
  exit 1
fi

log() {
  printf '[openskylight-seal %s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

handle_wifi_connections() {
  if [[ "$KEEP_WIFI" -eq 0 ]]; then
    log "Removing saved Wi-Fi / NetworkManager connections..."
    rm -f "${NM_CONNECTIONS_DIR}/"*
    return 0
  fi

  if [[ ! -d "$NM_CONNECTIONS_DIR" ]]; then
    log "No NetworkManager connections directory at ${NM_CONNECTIONS_DIR}; nothing to keep."
    return 0
  fi

  log "Preserving NetworkManager Wi-Fi profiles (sanitizing MAC/BSSID fields for cloning)..."
  python3 - "$NM_CONNECTIONS_DIR" "$KEEP_WIFI_FILTER" <<'PY'
import glob, os, sys

nm_dir, raw_filter = sys.argv[1], sys.argv[2].strip()
keep_all = raw_filter == "" or raw_filter.lower() == "all"
allowed = {item.strip().lower() for item in raw_filter.split(",") if item.strip()} if not keep_all else set()
strip_prefixes = ("mac-address=", "cloned-mac-address=", "seen-bssids=", "mac-address-blacklist=")

for path in sorted(glob.glob(os.path.join(nm_dir, "*.nmconnection"))):
    stem = os.path.splitext(os.path.basename(path))[0]
    with open(path, "r", encoding="utf-8") as fh:
        lines = fh.readlines()

    conn_id = ""
    for line in lines:
        if line.startswith("id="):
            conn_id = line[3:].strip()
            break

    if not keep_all:
        if stem.lower() not in allowed and conn_id.lower() not in allowed:
            os.remove(path)
            print(f"[openskylight-seal] Removed Wi-Fi profile: {conn_id or stem}")
            continue

    cleaned = [line for line in lines if not line.strip().startswith(strip_prefixes)]
    with open(path, "w", encoding="utf-8") as fh:
        fh.writelines(cleaned)
    os.chmod(path, 0o600)
    print(f"[openskylight-seal] Preserved & sanitized Wi-Fi profile: {conn_id or stem}")
PY
}

if [[ "${KIOSK_SEAL_WIFI_ONLY:-0}" == "1" ]]; then
  handle_wifi_connections
  exit 0
fi

KIOSK_HOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6 || true)"
if [[ -z "$KIOSK_HOME" ]]; then
  KIOSK_HOME="/home/${KIOSK_USER}"
fi

log "Stopping kiosk services..."
systemctl --user -M "${KIOSK_USER}@" stop openskylight.service whisper-stt.service 2>/dev/null || true
if command -v tailscale >/dev/null 2>&1; then
  tailscale logout 2>/dev/null || true
fi
systemctl stop tailscaled 2>/dev/null || true

log "Removing Tailscale state and SSH host keys..."
rm -f /var/lib/tailscale/tailscaled.state
rm -f /etc/ssh/ssh_host_*

handle_wifi_connections

log "Cleaning personal app data while preserving pre-installed extensions..."
for data_dir in "${KIOSK_HOME}/.config/openskylight" "${KIOSK_HOME}/.config/OpenSkyLight" "${KIOSK_HOME}/.config/Electron"; do
  if [[ -d "$data_dir" ]]; then
    rm -f "${data_dir}/openskylight.db" "${data_dir}/openskylight.db-wal" "${data_dir}/openskylight.db-shm"
    rm -f "${data_dir}/last-healthy-boot.json"
    rm -rf "${data_dir}/extensions-data" "${data_dir}/home-background"
    rm -rf "${data_dir}/Local Storage" "${data_dir}/Session Storage" "${data_dir}/Cache" "${data_dir}/Code Cache" "${data_dir}/GPUCache"
    rm -f "${data_dir}/Cookies" "${data_dir}/Cookies-journal" "${data_dir}/Preferences" "${data_dir}/SingletonLock" "${data_dir}/SingletonCookie" "${data_dir}/SingletonSocket"
    if [[ -d "${data_dir}/extensions" ]]; then
      log "Preserved extensions in ${data_dir}/extensions"
    fi
  fi
done

log "Clearing local backups, updater failure history, and shell histories..."
rm -rf "${KIOSK_HOME}/.local/share/openskylight-backups/"*
rm -f /var/lib/openskylight-updater/failed-versions
rm -f /root/.bash_history "${KIOSK_HOME}/.bash_history"
rm -f /boot/efi/openskylight-enroll.env /etc/openskylight-enroll.env

log "Resetting machine-id..."
truncate -s 0 /etc/machine-id
if [[ -f /var/lib/dbus/machine-id && ! -L /var/lib/dbus/machine-id ]]; then
  truncate -s 0 /var/lib/dbus/machine-id
fi

log "Enabling openskylight-firstboot.service..."
systemctl enable openskylight-firstboot.service 2>/dev/null || true

sync
log "Seal complete! Power off and boot Clonezilla Live USB to capture the golden image."

if [[ "$POWEROFF" -eq 1 ]]; then
  log "Powering off..."
  systemctl poweroff
fi
