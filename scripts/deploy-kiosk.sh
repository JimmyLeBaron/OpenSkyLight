#!/usr/bin/env bash
set -euo pipefail

# Deploy the latest pushed branch to a Linux kiosk over SSH via git pull.
# All host/user specifics come from environment variables so this script
# stays safe for a public repository.
#
# Required env vars:
#   KIOSK_SSH       SSH target (e.g. root@my-kiosk.local)
#
# Optional env vars:
#   KIOSK_USER      Unprivileged user running OpenSkyLight (default: dietpi)
#   KIOSK_DIR       Checkout directory on the kiosk (default: /opt/openskylight)
#   KIOSK_BRANCH    Git branch to pull (default: main)
#   KIOSK_NODE_BIN  Extra PATH entry containing node/npm on the kiosk
#   KIOSK_SERVICE   Systemd user service name (default: openskylight.service)
#   SKIP_TESTS      Set to 1 to skip running npm test on the kiosk

KIOSK_SSH="${KIOSK_SSH:?Set KIOSK_SSH (e.g. root@my-kiosk.local)}"
KIOSK_USER="${KIOSK_USER:-dietpi}"
KIOSK_DIR="${KIOSK_DIR:-/opt/openskylight}"
KIOSK_BRANCH="${KIOSK_BRANCH:-main}"
KIOSK_NODE_BIN="${KIOSK_NODE_BIN:-}"
KIOSK_SERVICE="${KIOSK_SERVICE:-openskylight.service}"
SKIP_TESTS="${SKIP_TESTS:-0}"

PATH_PREFIX=""
if [[ -n "$KIOSK_NODE_BIN" ]]; then
  PATH_PREFIX="PATH=\"${KIOSK_NODE_BIN}:\$PATH\" "
fi

ssh -o ConnectTimeout=10 "$KIOSK_SSH" bash -s -- \
  "$KIOSK_USER" "$KIOSK_DIR" "$KIOSK_BRANCH" "$KIOSK_NODE_BIN" "$KIOSK_SERVICE" "$SKIP_TESTS" <<'REMOTE'
set -euo pipefail
KUSER="$1"
KDIR="$2"
KBRANCH="$3"
KNODE="$4"
KSERVICE="$5"
KSKIP="$6"

# Serialize concurrent deploys on the kiosk itself as defense in depth.
if command -v flock >/dev/null 2>&1; then
  exec 9>/tmp/openskylight-deploy.lock
  if ! flock -n 9; then
    echo "Another deploy is in progress on $(hostname) — waiting for lock..."
    flock 9
  fi
fi

su - "$KUSER" -c "
  set -euo pipefail
  if [ -n '${KNODE}' ]; then
    export PATH='${KNODE}':\"\$PATH\"
  fi
  cd '${KDIR}'
  LOCK_BEFORE=\$(sha256sum package-lock.json 2>/dev/null | awk '{print \$1}' || echo none)
  git fetch origin '${KBRANCH}'
  git pull --ff-only origin '${KBRANCH}'
  LOCK_AFTER=\$(sha256sum package-lock.json 2>/dev/null | awk '{print \$1}' || echo none)
  if [ \"\$LOCK_BEFORE\" != \"\$LOCK_AFTER\" ]; then
    echo 'package-lock.json changed — running npm ci (rebuilds native modules for Electron ABI)...'
    npm ci
  fi
  npm run build
  if [ '${KSKIP}' != '1' ]; then
    npm test
  fi
"

systemctl --user -M "${KUSER}@" restart "${KSERVICE}"
STATUS=$(systemctl --user -M "${KUSER}@" is-active "${KSERVICE}")
echo "Service ${KSERVICE}: ${STATUS}"
if [ "$STATUS" != "active" ]; then
  exit 1
fi
REMOTE
