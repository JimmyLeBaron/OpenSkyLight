#!/usr/bin/env bash
set -euo pipefail

# Generalizes a golden OpenSkyLight kiosk laptop right before capturing a
# Clonezilla disk image. Strips machine-unique IDs, SSH host keys, Tailscale
# state, Wi-Fi credentials, and user databases/history while PRESERVING
# pre-installed extension bundles under <userData>/extensions/.

if [[ "$(id -u)" -ne 0 ]]; then
  echo "ERROR: Please run this script as root (sudo)." >&2
  exit 1
fi

CONFIRM=0
POWEROFF=0
KIOSK_USER="dietpi"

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
    --poweroff)
      POWEROFF=1
      shift
      ;;
    -h|--help)
      cat <<'EOF'
Usage: sudo bash scripts/kiosk-seal.sh --yes [options]

Options:
  --yes               Confirm you want to strip machine state for imaging (required)
  --user <username>   Kiosk username (default: dietpi)
  --poweroff          Power off immediately after sealing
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

KIOSK_HOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6 || true)"
if [[ -z "$KIOSK_HOME" ]]; then
  KIOSK_HOME="/home/${KIOSK_USER}"
fi

log() {
  printf '[openskylight-seal %s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

log "Stopping kiosk services..."
systemctl --user -M "${KIOSK_USER}@" stop openskylight.service whisper-stt.service 2>/dev/null || true
if command -v tailscale >/dev/null 2>&1; then
  tailscale logout 2>/dev/null || true
fi
systemctl stop tailscaled 2>/dev/null || true

log "Removing Tailscale state and SSH host keys..."
rm -f /var/lib/tailscale/tailscaled.state
rm -f /etc/ssh/ssh_host_*

log "Removing saved Wi-Fi / NetworkManager connections..."
rm -f /etc/NetworkManager/system-connections/*

log "Cleaning personal app data while preserving pre-installed extensions..."
for data_dir in "${KIOSK_HOME}/.config/OpenSkyLight" "${KIOSK_HOME}/.config/Electron"; do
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
