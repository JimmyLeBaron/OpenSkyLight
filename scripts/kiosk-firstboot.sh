#!/usr/bin/env bash
set -euo pipefail

# First-boot enrollment script for cloned OpenSkyLight kiosks.
# Sets unique hostname, configures the update channel (beta/stable), joins
# Tailscale with Tailscale SSH enabled, shreds the auth key file, and disables itself.
#
# Can also be run manually on a freshly flashed kiosk:
#   sudo /usr/local/bin/openskylight-firstboot \
#     --hostname skylight-example --authkey tskey-auth-... --channel stable

ENROLL_FILE="${ENROLL_FILE:-}"
UPDATER_ENV="${UPDATER_ENV:-/etc/openskylight-updater.env}"
HOSTNAMECTL_CMD="${HOSTNAMECTL_CMD:-hostnamectl}"
TAILSCALE_CMD="${TAILSCALE_CMD:-tailscale}"
SYSTEMCTL_CMD="${SYSTEMCTL_CMD:-systemctl}"
SSH_KEYGEN_CMD="${SSH_KEYGEN_CMD:-ssh-keygen}"
SSH_HOST_KEY_DIR="${SSH_HOST_KEY_DIR:-/etc/ssh}"
UNIT_NAME="${UNIT_NAME:-openskylight-firstboot.service}"
DISABLE_SELF_CMD="${DISABLE_SELF_CMD:-}"

CLI_HOSTNAME=""
CLI_AUTHKEY=""
CLI_TAGS=""
CLI_CHANNEL=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --hostname)
      CLI_HOSTNAME="$2"
      shift 2
      ;;
    --authkey)
      CLI_AUTHKEY="$2"
      shift 2
      ;;
    --tags)
      CLI_TAGS="$2"
      shift 2
      ;;
    --channel)
      CLI_CHANNEL="$2"
      shift 2
      ;;
    --enroll-file)
      ENROLL_FILE="$2"
      shift 2
      ;;
    -h|--help)
      cat <<'EOF'
Usage: sudo openskylight-firstboot [options]

Options:
  --hostname <name>       Unique kiosk hostname (e.g. skylight-family)
  --authkey <key>         Tailscale pre-authorized auth key
  --tags <tag:...>        Tailscale tags (default: tag:skylight)
  --channel <stable|beta> Update channel (default: stable)
  --enroll-file <path>    Path to enrollment env file
EOF
      exit 0
      ;;
    *)
      echo "ERROR: Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

log() {
  printf '[openskylight-firstboot %s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

# Regenerate SSH host keys if they were stripped by kiosk-seal.sh.
if [[ -d "$SSH_HOST_KEY_DIR" ]] && ! compgen -G "${SSH_HOST_KEY_DIR}/ssh_host_*_key" >/dev/null; then
  log "Regenerating SSH host keys..."
  "$SSH_KEYGEN_CMD" -A
fi

# Locate enrollment file if not provided via CLI flags.
FOUND_ENROLL_FILE=""
if [[ -n "$ENROLL_FILE" ]]; then
  if [[ -f "$ENROLL_FILE" ]]; then
    FOUND_ENROLL_FILE="$ENROLL_FILE"
  fi
else
  for candidate in /boot/efi/openskylight-enroll.env /etc/openskylight-enroll.env; do
    if [[ -f "$candidate" ]]; then
      FOUND_ENROLL_FILE="$candidate"
      break
    fi
  done
fi

KIOSK_HOSTNAME=""
TAILSCALE_AUTHKEY=""
TAILSCALE_TAGS="tag:skylight"
UPDATE_CHANNEL="stable"

if [[ -n "$FOUND_ENROLL_FILE" ]]; then
  log "Loading enrollment config from $FOUND_ENROLL_FILE"
  # shellcheck source=/dev/null
  source "$FOUND_ENROLL_FILE"
fi

if [[ -n "$CLI_HOSTNAME" ]]; then KIOSK_HOSTNAME="$CLI_HOSTNAME"; fi
if [[ -n "$CLI_AUTHKEY" ]]; then TAILSCALE_AUTHKEY="$CLI_AUTHKEY"; fi
if [[ -n "$CLI_TAGS" ]]; then TAILSCALE_TAGS="$CLI_TAGS"; fi
if [[ -n "$CLI_CHANNEL" ]]; then UPDATE_CHANNEL="$CLI_CHANNEL"; fi

if [[ -z "$KIOSK_HOSTNAME" && -z "$TAILSCALE_AUTHKEY" ]]; then
  log "No enrollment config found; leaving firstboot armed until config is provided."
  exit 0
fi

if [[ -z "$KIOSK_HOSTNAME" || -z "$TAILSCALE_AUTHKEY" ]]; then
  log "ERROR: Both KIOSK_HOSTNAME and TAILSCALE_AUTHKEY are required."
  exit 1
fi

if [[ ! "$KIOSK_HOSTNAME" =~ ^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$ ]]; then
  log "ERROR: Invalid hostname '$KIOSK_HOSTNAME'."
  exit 1
fi

if [[ "$UPDATE_CHANNEL" != "stable" && "$UPDATE_CHANNEL" != "beta" ]]; then
  log "ERROR: UPDATE_CHANNEL must be 'stable' or 'beta' (got '$UPDATE_CHANNEL')."
  exit 1
fi

log "Setting hostname to $KIOSK_HOSTNAME..."
"$HOSTNAMECTL_CMD" set-hostname "$KIOSK_HOSTNAME"

if [[ -f "$UPDATER_ENV" ]]; then
  log "Setting update channel to $UPDATE_CHANNEL in $UPDATER_ENV..."
  python3 - "$UPDATER_ENV" "$UPDATE_CHANNEL" <<'PY'
import sys

path, channel = sys.argv[1], sys.argv[2]
with open(path, "r", encoding="utf-8") as fh:
    lines = fh.readlines()

found = False
out = []
for line in lines:
    if line.startswith("CHANNEL="):
        out.append(f'CHANNEL="{channel}"\n')
        found = True
    else:
        out.append(line)
if not found:
    out.append(f'CHANNEL="{channel}"\n')

with open(path, "w", encoding="utf-8") as fh:
    fh.writelines(out)
PY
fi

log "Joining Tailscale as $KIOSK_HOSTNAME (tags=$TAILSCALE_TAGS, ssh=enabled)..."
"$TAILSCALE_CMD" up \
  --authkey="$TAILSCALE_AUTHKEY" \
  --hostname="$KIOSK_HOSTNAME" \
  --advertise-tags="$TAILSCALE_TAGS" \
  --ssh

if [[ -n "$FOUND_ENROLL_FILE" && -f "$FOUND_ENROLL_FILE" ]]; then
  log "Removing enrollment file containing auth key..."
  if command -v shred >/dev/null 2>&1; then
    shred -u "$FOUND_ENROLL_FILE" 2>/dev/null || rm -f "$FOUND_ENROLL_FILE"
  else
    rm -f "$FOUND_ENROLL_FILE"
  fi
fi

log "Disabling $UNIT_NAME..."
if [[ -n "$DISABLE_SELF_CMD" ]]; then
  "$DISABLE_SELF_CMD" disable "$UNIT_NAME"
else
  "$SYSTEMCTL_CMD" disable "$UNIT_NAME" 2>/dev/null || true
fi

log "Enrollment complete for $KIOSK_HOSTNAME (channel=$UPDATE_CHANNEL)."
