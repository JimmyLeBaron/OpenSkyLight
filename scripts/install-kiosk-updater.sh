#!/usr/bin/env bash
set -euo pipefail

# Provisions the OpenSkyLight nightly auto-updater systemd service & timer on a Linux kiosk.
# Run as root:
#   sudo bash scripts/install-kiosk-updater.sh --repo <owner>/OpenSkyLight --channel stable --user <kiosk-user> --configure-service

if [[ "$(id -u)" -ne 0 ]]; then
  echo "ERROR: Please run this script as root (sudo)." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GITHUB_REPO=""
CHANNEL="stable"
KIOSK_USER=""
KIOSK_SERVICE="openskylight.service"
SERVICE_SCOPE="user"
GITHUB_TOKEN=""
ON_CALENDAR="03:30:00"
CONFIGURE_SERVICE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo)
      GITHUB_REPO="$2"
      shift 2
      ;;
    --channel)
      CHANNEL="$2"
      shift 2
      ;;
    --user)
      KIOSK_USER="$2"
      shift 2
      ;;
    --service)
      KIOSK_SERVICE="$2"
      shift 2
      ;;
    --scope)
      SERVICE_SCOPE="$2"
      shift 2
      ;;
    --token)
      GITHUB_TOKEN="$2"
      shift 2
      ;;
    --on-calendar)
      ON_CALENDAR="$2"
      shift 2
      ;;
    --configure-service)
      CONFIGURE_SERVICE=1
      shift
      ;;
    -h|--help)
      cat <<'EOF'
Usage: sudo bash scripts/install-kiosk-updater.sh --repo <owner>/OpenSkyLight [options]

Options:
  --repo <owner/repo>      GitHub repository hosting releases (required)
  --channel <stable|beta>  Release channel (default: stable)
  --user <username>        Kiosk user owning the app & Electron data dir (required)
  --service <unit>         Systemd service name to restart (default: openskylight.service)
  --scope <user|system>    Systemd unit scope (default: user)
  --token <token>          Optional GitHub token (for private repos or higher rate limits)
  --on-calendar <spec>     systemd timer schedule (default: 03:30:00)
  --configure-service      Update ExecStart (preserving --* flags) to /opt/openskylight-current/openskylight
EOF
      exit 0
      ;;
    *)
      echo "ERROR: Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ -z "$GITHUB_REPO" ]]; then
  echo "ERROR: --repo <owner/repo> is required." >&2
  exit 1
fi

if [[ -z "$KIOSK_USER" ]]; then
  echo "ERROR: --user <username> is required." >&2
  exit 1
fi

if [[ "$CHANNEL" != "stable" && "$CHANNEL" != "beta" ]]; then
  echo "ERROR: --channel must be 'stable' or 'beta'." >&2
  exit 1
fi

if [[ "$SERVICE_SCOPE" != "user" && "$SERVICE_SCOPE" != "system" ]]; then
  echo "ERROR: --scope must be 'user' or 'system'." >&2
  exit 1
fi

KIOSK_HOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6 || true)"
if [[ -z "$KIOSK_HOME" ]]; then
  KIOSK_HOME="/home/${KIOSK_USER}"
fi

install -m 0755 "${SCRIPT_DIR}/kiosk-autoupdate.sh" /usr/local/bin/openskylight-autoupdate
mkdir -p /opt/openskylight-releases /var/lib/openskylight-updater

ENV_PATH="/etc/openskylight-updater.env"
cat >"$ENV_PATH" <<EOF
GITHUB_REPO="${GITHUB_REPO}"
CHANNEL="${CHANNEL}"
KIOSK_USER="${KIOSK_USER}"
KIOSK_SERVICE="${KIOSK_SERVICE}"
SERVICE_SCOPE="${SERVICE_SCOPE}"
INSTALL_ROOT="/opt/openskylight"
RELEASES_DIR="/opt/openskylight-releases"
CURRENT_LINK="/opt/openskylight-current"
PREV_LINK="/opt/openskylight-prev"
STATE_DIR="/var/lib/openskylight-updater"
HEALTH_WAIT_SECONDS="45"
EOF
if [[ -n "$GITHUB_TOKEN" ]]; then
  printf 'GITHUB_TOKEN="%s"\n' "$GITHUB_TOKEN" >>"$ENV_PATH"
  chmod 0600 "$ENV_PATH"
else
  chmod 0644 "$ENV_PATH"
fi

if [[ "$CONFIGURE_SERVICE" -eq 1 ]]; then
  if [[ "$SERVICE_SCOPE" == "user" ]]; then
    UNIT_PATH="${KIOSK_HOME}/.config/systemd/user/${KIOSK_SERVICE}"
  else
    UNIT_PATH="/etc/systemd/system/${KIOSK_SERVICE}"
  fi

  if [[ -f "$UNIT_PATH" ]]; then
    BACKUP_PATH="${UNIT_PATH}.bak-$(date +%Y%m%d%H%M%S)"
    cp "$UNIT_PATH" "$BACKUP_PATH"
    echo "Backed up ${UNIT_PATH} to ${BACKUP_PATH}"

    MIGRATE_ENV=""
    if [[ -f "${KIOSK_HOME}/.config/Electron/openskylight.db" && ! -f "${KIOSK_HOME}/.config/openskylight/openskylight.db" && ! -f "${KIOSK_HOME}/.config/OpenSkyLight/openskylight.db" ]]; then
      MIGRATE_ENV="OSL_USER_DATA=${KIOSK_HOME}/.config/Electron"
      printf 'BOOT_MARKER_PATH="%s"\n' "${KIOSK_HOME}/.config/Electron/last-healthy-boot.json" >>"$ENV_PATH"
      echo "Detected existing DB under .config/Electron — preserving via OSL_USER_DATA."
    fi

    python3 - "$UNIT_PATH" "$MIGRATE_ENV" <<'PY'
import sys

unit_path, migrate_env = sys.argv[1], sys.argv[2]
with open(unit_path, "r", encoding="utf-8") as fh:
    lines = fh.readlines()

has_osl_user_data = any(line.startswith("Environment=") and "OSL_USER_DATA=" in line for line in lines)
has_working_dir = any(line.startswith("WorkingDirectory=") for line in lines)
out = []
inserted_env = False

for line in lines:
    if line.startswith("WorkingDirectory="):
        out.append("WorkingDirectory=/opt/openskylight-current\n")
        continue
    if line.startswith("ExecStart="):
        raw_cmd = line[len("ExecStart="):].strip()
        flags = [tok for tok in raw_cmd.split() if tok.startswith("--")]
        if migrate_env and not has_osl_user_data and not inserted_env:
            out.append(f"Environment={migrate_env}\n")
            inserted_env = True
        if not has_working_dir:
            out.append("WorkingDirectory=/opt/openskylight-current\n")
            has_working_dir = True
        suffix = (" " + " ".join(flags)) if flags else ""
        out.append(f"ExecStart=/opt/openskylight-current/openskylight{suffix}\n")
        continue
    out.append(line)

with open(unit_path, "w", encoding="utf-8") as fh:
    fh.writelines(out)
PY

    if [[ "$SERVICE_SCOPE" == "user" ]]; then
      chown "${KIOSK_USER}:${KIOSK_USER}" "$UNIT_PATH" "$BACKUP_PATH"
      systemctl --user -M "${KIOSK_USER}@" daemon-reload || true
    else
      systemctl daemon-reload
    fi
    echo "Updated ${UNIT_PATH} to launch /opt/openskylight-current/openskylight"
  else
    echo "WARNING: ${UNIT_PATH} not found; configure your kiosk service to run /opt/openskylight-current/openskylight manually." >&2
  fi
fi

cat >/etc/systemd/system/openskylight-autoupdate.service <<'EOF'
[Unit]
Description=OpenSkyLight Kiosk Auto-Updater
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/openskylight-autoupdate
TimeoutStartSec=600
EOF

cat >/etc/systemd/system/openskylight-autoupdate.timer <<EOF
[Unit]
Description=Nightly OpenSkyLight Kiosk Auto-Update Timer

[Timer]
OnCalendar=${ON_CALENDAR}
RandomizedDelaySec=20m
Persistent=true

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now openskylight-autoupdate.timer

echo "Installed openskylight-autoupdate timer (${ON_CALENDAR}, channel=${CHANNEL})."
echo "Test run: sudo /usr/local/bin/openskylight-autoupdate"
echo "Logs:     journalctl -u openskylight-autoupdate.service -n 50 --no-pager"
