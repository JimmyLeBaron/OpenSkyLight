#!/usr/bin/env bash
set -euo pipefail

# Provisions a fresh DietPi x86_64 UEFI laptop into a golden OpenSkyLight kiosk
# image ready to be sealed (scripts/kiosk-seal.sh) and cloned with Clonezilla.
#
# Example:
#   sudo bash scripts/kiosk-provision.sh \
#     --repo <owner>/OpenSkyLight \
#     --user dietpi \
#     --channel stable \
#     --extensions <owner>/openskylight-family-hub,<owner>/openskylight-gospel-library \
#     --local-extensions /path/to/video-calling.zip

if [[ "$(id -u)" -ne 0 ]]; then
  echo "ERROR: Please run this script as root (sudo)." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

GITHUB_REPO=""
KIOSK_USER="dietpi"
CHANNEL="stable"
EXTENSIONS_CSV=""
LOCAL_EXTENSIONS_CSV=""
GITHUB_TOKEN=""
SKIP_WAYDROID=0
SKIP_WHISPER=0
SKIP_RDP=0
SKIP_TAILSCALE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo)
      GITHUB_REPO="$2"
      shift 2
      ;;
    --user)
      KIOSK_USER="$2"
      shift 2
      ;;
    --channel)
      CHANNEL="$2"
      shift 2
      ;;
    --extensions)
      EXTENSIONS_CSV="$2"
      shift 2
      ;;
    --local-extensions)
      LOCAL_EXTENSIONS_CSV="$2"
      shift 2
      ;;
    --token)
      GITHUB_TOKEN="$2"
      shift 2
      ;;
    --skip-waydroid)
      SKIP_WAYDROID=1
      shift
      ;;
    --skip-whisper)
      SKIP_WHISPER=1
      shift
      ;;
    --skip-rdp)
      SKIP_RDP=1
      shift
      ;;
    --skip-tailscale)
      SKIP_TAILSCALE=1
      shift
      ;;
    -h|--help)
      cat <<'EOF'
Usage: sudo bash scripts/kiosk-provision.sh --repo <owner>/OpenSkyLight [options]

Options:
  --repo <owner/repo>              GitHub repository hosting OpenSkyLight releases (required)
  --user <username>                Unprivileged kiosk user (default: dietpi)
  --channel <stable|beta>          Default update channel (default: stable)
  --extensions <repo1,repo2>       Comma-separated GitHub extension repos to pre-install
  --local-extensions <p1,p2>       Comma-separated local extension dirs or .zip files to pre-install
  --token <token>                  Optional GitHub token for private repos / rate limits
  --skip-waydroid                  Skip Waydroid + Paprika launcher setup
  --skip-whisper                   Skip local whisper.cpp STT build and service
  --skip-rdp                       Skip gnome-remote-desktop loopback setup
  --skip-tailscale                 Skip Tailscale installation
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

if [[ "$CHANNEL" != "stable" && "$CHANNEL" != "beta" ]]; then
  echo "ERROR: --channel must be 'stable' or 'beta'." >&2
  exit 1
fi

if ! id "$KIOSK_USER" >/dev/null 2>&1; then
  echo "ERROR: User '$KIOSK_USER' does not exist." >&2
  exit 1
fi

KIOSK_UID="$(id -u "$KIOSK_USER")"
KIOSK_HOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6 || true)"
if [[ -z "$KIOSK_HOME" ]]; then
  KIOSK_HOME="/home/${KIOSK_USER}"
fi
EXT_DIR="${KIOSK_HOME}/.config/openskylight/extensions"

log() {
  printf '[openskylight-provision %s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

log "1/11 Installing system packages..."
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends \
  curl \
  tar \
  git \
  cmake \
  build-essential \
  python3 \
  sqlite3 \
  ddcutil \
  chromium \
  geoclue-2.0 \
  network-manager \
  gdm3 \
  gnome-shell \
  gnome-control-center \
  gnome-remote-desktop \
  unattended-upgrades \
  ca-certificates \
  gnupg

log "1b/11 Kiosk hardware access: NetworkManager ownership, DDC/CI (i2c), theme sudoers..."
# DietPi ships ifupdown; let NetworkManager manage Wi-Fi/Ethernet so GNOME Settings Wi-Fi works.
mkdir -p /etc/NetworkManager/conf.d
cat >/etc/NetworkManager/conf.d/10-openskylight.conf <<'EOF'
[main]
plugins=keyfile

[connection]
# Wi-Fi power saving can make the kiosk miss phones trying to reach the Phone Companion.
wifi.powersave=2
EOF

# Move DietPi ifupdown interface configs aside so they do not fight NetworkManager on next boot.
# Do NOT run ifdown here so an active SSH session is not disrupted mid-provision.
for iface_cfg in /etc/network/interfaces.d/wlan0.conf /etc/network/interfaces.d/eth0.conf; do
  if [[ -f "$iface_cfg" ]]; then
    mkdir -p /etc/network/interfaces.d.dietpi-bak
    mv -f "$iface_cfg" /etc/network/interfaces.d.dietpi-bak/
    log "Moved ${iface_cfg} to /etc/network/interfaces.d.dietpi-bak/ (NetworkManager will own interface on reboot)."
  fi
done

# External-monitor brightness uses ddcutil (DDC/CI over VGA/HDMI/DP), which needs /dev/i2c-*.
echo "i2c-dev" >/etc/modules-load.d/i2c-dev.conf
modprobe i2c-dev || true
getent group i2c >/dev/null || groupadd --system i2c
usermod -aG i2c,video "$KIOSK_USER"
cat >/etc/udev/rules.d/60-openskylight-i2c.rules <<'EOF'
KERNEL=="i2c-[0-9]*", GROUP="i2c", MODE="0660"
EOF
udevadm control --reload-rules || true

# OpenSkyLight (running as the kiosk user) switches Waydroid light/dark mode; allow only that command.
cat >/etc/sudoers.d/openskylight-theme <<EOF
${KIOSK_USER} ALL=(root) NOPASSWD: /usr/bin/waydroid shell -- cmd uimode night yes, /usr/bin/waydroid shell -- cmd uimode night no
EOF
chmod 0440 /etc/sudoers.d/openskylight-theme
visudo -cf /etc/sudoers.d/openskylight-theme >/dev/null

# Allow OpenSkyLight to power off or reboot the kiosk cleanly without a password prompt.
cat >/etc/sudoers.d/openskylight-power <<EOF
${KIOSK_USER} ALL=(root) NOPASSWD: /usr/bin/systemctl poweroff, /usr/bin/systemctl reboot
EOF
chmod 0440 /etc/sudoers.d/openskylight-power
visudo -cf /etc/sudoers.d/openskylight-power >/dev/null

log "2/11 Configuring GDM3 Wayland autologin for ${KIOSK_USER}..."
mkdir -p /etc/gdm3
cat >/etc/gdm3/daemon.conf <<EOF
[daemon]
WaylandEnable=true
AutomaticLoginEnable=True
AutomaticLogin=${KIOSK_USER}

[security]

[xdmcp]

[chooser]

[debug]
EOF

log "3/11 Hardening logind, journald cap, and security-only unattended-upgrades..."
mkdir -p /etc/systemd/logind.conf.d /etc/systemd/journald.conf.d
cat >/etc/systemd/logind.conf.d/10-openskylight-kiosk.conf <<'EOF'
[Login]
HandleLidSwitch=ignore
HandleLidSwitchExternalPower=ignore
HandleLidSwitchDocked=ignore
IdleAction=ignore
EOF

cat >/etc/systemd/journald.conf.d/10-openskylight-size.conf <<'EOF'
[Journal]
SystemMaxUse=200M
EOF
systemctl restart systemd-journald || true

cat >/etc/apt/apt.conf.d/51openskylight-security <<'EOF'
Unattended-Upgrade::Allowed-Origins {
    "${distro_id}:${distro_codename}-security";
};
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:00";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
EOF
systemctl enable --now unattended-upgrades || true
# DietPi masks apt-daily timers by default; unmask them so security unattended-upgrades actually run.
systemctl unmask apt-daily.service apt-daily.timer apt-daily-upgrade.service apt-daily-upgrade.timer 2>/dev/null || true
systemctl enable --now apt-daily.timer apt-daily-upgrade.timer 2>/dev/null || true

log "4/11 Installing kiosk-topbar@openskylight GNOME Shell extension and dconf defaults..."
GNOME_EXT_DST="${KIOSK_HOME}/.local/share/gnome-shell/extensions/kiosk-topbar@openskylight"
mkdir -p "$GNOME_EXT_DST"
cp -f "${REPO_ROOT}/kiosk/gnome-shell/kiosk-topbar@openskylight/extension.js" "${GNOME_EXT_DST}/extension.js"
cp -f "${REPO_ROOT}/kiosk/gnome-shell/kiosk-topbar@openskylight/metadata.json" "${GNOME_EXT_DST}/metadata.json"
chown -R "${KIOSK_USER}:${KIOSK_USER}" "${KIOSK_HOME}/.local"

mkdir -p /etc/dconf/profile /etc/dconf/db/local.d
cat >/etc/dconf/profile/user <<'EOF'
user-db:user
system-db:local
EOF

cat >/etc/dconf/db/local.d/00-openskylight-kiosk <<'EOF'
[org/gnome/desktop/session]
idle-delay=uint32 0

[org/gnome/desktop/screensaver]
lock-enabled=false

[org/gnome/settings-daemon/plugins/power]
power-button-action='interactive'
sleep-inactive-ac-type='nothing'
sleep-inactive-battery-type='nothing'

[org/gnome/desktop/datetime]
automatic-timezone=true

[org/gnome/system/location]
enabled=true

[org/gnome/desktop/a11y/applications]
screen-keyboard-enabled=true

[org/gnome/shell]
disable-user-extensions=false
enabled-extensions=['kiosk-topbar@openskylight']
welcome-dialog-last-shown-version='48'
EOF
dconf update

log "5/11 Preparing systemd --user directory and lingering..."
# DietPi masks systemd-logind.service by default, which blocks GDM3, pam_systemd, loginctl, and user units.
systemctl unmask systemd-logind.service 2>/dev/null || true
systemctl daemon-reload
systemctl start systemd-logind.service || true
USER_UNIT_DIR="${KIOSK_HOME}/.config/systemd/user"
mkdir -p "$USER_UNIT_DIR" "${KIOSK_HOME}/.config/autostart" "${KIOSK_HOME}/.local/bin"
loginctl enable-linger "$KIOSK_USER" || true

if [[ "$SKIP_WHISPER" -eq 0 ]]; then
  log "6/11 Building local whisper.cpp STT server and installing watchdog..."
  if [[ ! -d /opt/whisper-cpp/.git ]]; then
    git clone --depth 1 https://github.com/ggml-org/whisper.cpp.git /opt/whisper-cpp
  fi
  cmake -S /opt/whisper-cpp -B /opt/whisper-cpp/build -DWHISPER_BUILD_SERVER=ON
  cmake --build /opt/whisper-cpp/build --target whisper-server -j"$(nproc)"
  if [[ ! -f /opt/whisper-cpp/models/ggml-base.en-q5_1.bin ]]; then
    bash /opt/whisper-cpp/models/download-ggml-model.sh base.en-q5_1
  fi
  chown -R "${KIOSK_USER}:${KIOSK_USER}" /opt/whisper-cpp

  cat >"${KIOSK_HOME}/.local/bin/whisper-stt-watchdog.sh" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

if ! systemctl --user is-active --quiet whisper-stt.service; then
  exit 0
fi

for attempt in 1 2 3; do
  if curl -sf --max-time 4 http://127.0.0.1:8178/health >/dev/null; then
    exit 0
  fi
  if [ "$attempt" -lt 3 ]; then
    sleep 5
  fi
done

echo "whisper-stt-watchdog: /health failed 3 times, restarting whisper-stt.service" >&2
systemctl --user restart whisper-stt.service
EOF
  chmod 0755 "${KIOSK_HOME}/.local/bin/whisper-stt-watchdog.sh"

  cat >"${USER_UNIT_DIR}/whisper-stt.service" <<'EOF'
[Unit]
Description=Local Whisper.cpp Speech-to-Text Server (OpenSkyLight)
After=network.target
StartLimitIntervalSec=0

[Service]
ExecStart=/opt/whisper-cpp/build/bin/whisper-server --host 127.0.0.1 --port 8178 -t 4 -m /opt/whisper-cpp/models/ggml-base.en-q5_1.bin -l en -sns
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
EOF

  cat >"${USER_UNIT_DIR}/whisper-stt-watchdog.service" <<EOF
[Unit]
Description=Health watchdog for local Whisper STT server
After=whisper-stt.service

[Service]
Type=oneshot
ExecStart=${KIOSK_HOME}/.local/bin/whisper-stt-watchdog.sh
EOF

  cat >"${USER_UNIT_DIR}/whisper-stt-watchdog.timer" <<'EOF'
[Unit]
Description=Periodic health check for local Whisper STT server

[Timer]
OnBootSec=90s
OnUnitActiveSec=2min
AccuracySec=15s

[Install]
WantedBy=timers.target
EOF
else
  log "6/11 Skipping whisper.cpp (--skip-whisper)."
fi

if [[ "$SKIP_WAYDROID" -eq 0 ]]; then
  log "7/11 Installing Waydroid and Paprika kiosk launcher..."
  if ! command -v waydroid >/dev/null 2>&1; then
    curl -fsSL https://repo.waydro.id | bash
    apt-get install -y waydroid
  fi
  echo "binder_linux" >/etc/modules-load.d/waydroid.conf
  cat >/etc/modprobe.d/waydroid.conf <<'EOF'
options binder_linux devices=anbox-binder,anbox-hwbinder,anbox-vndbinder
EOF
  modprobe binder_linux || true
  if [[ ! -d /var/lib/waydroid/overlay ]]; then
    waydroid init -s GAPPS || true
  fi
  if [[ -f /var/lib/waydroid/waydroid.cfg ]] && ! grep -q "gralloc.gbm.legacy" /var/lib/waydroid/waydroid.cfg; then
    python3 - <<'PY'
p = "/var/lib/waydroid/waydroid.cfg"
with open(p, "r", encoding="utf-8") as fh:
    txt = fh.read()
if "[properties]" in txt:
    txt = txt.replace("[properties]", "[properties]\ngralloc.gbm.legacy = true", 1)
else:
    txt = txt.rstrip() + "\n\n[properties]\ngralloc.gbm.legacy = true\n"
with open(p, "w", encoding="utf-8") as fh:
    fh.write(txt)
PY
    waydroid upgrade -o || true
  fi

  cat >/usr/local/bin/waydroid-kiosk-ctl <<EOF
#!/usr/bin/env bash
set -euo pipefail

MODE="\${1:-open}"
TARGET="\${2:-paprika}"
KUSER="${KIOSK_USER}"
KUID="${KIOSK_UID}"

run_as_user() {
  if [ "\$(id -un)" = "\$KUSER" ]; then
    "\$@"
  else
    su - "\$KUSER" -c "XDG_RUNTIME_DIR=/run/user/\${KUID} WAYLAND_DISPLAY=wayland-0 DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/\${KUID}/bus \$*"
  fi
}

case "\$MODE" in
  open)
    for _ in \$(seq 1 20); do
      if run_as_user waydroid app list >/dev/null 2>&1; then
        break
      fi
      sleep 0.5
    done

    if [ "\$TARGET" = "ui" ]; then
      run_as_user waydroid show-full-ui >/dev/null 2>&1 &
    elif run_as_user waydroid app list 2>/dev/null | grep -q "com.hindsightlabs.paprika.android.v3"; then
      run_as_user waydroid app launch com.hindsightlabs.paprika.android.v3 >/dev/null 2>&1 &
    else
      run_as_user waydroid show-full-ui >/dev/null 2>&1 &
    fi

    sleep 0.3
    run_as_user touch "/run/user/\${KUID}/raise-waydroid"
    ;;
  close)
    true
    ;;
  *)
    echo "Usage: \$0 {open [paprika|ui]|close}" >&2
    exit 1
    ;;
esac
EOF
  chmod 0755 /usr/local/bin/waydroid-kiosk-ctl

  cat >/etc/systemd/system/waydroid-native.service <<EOF
[Unit]
Description=Native Waydroid Session on OpenSkyLight Kiosk
After=gdm3.service waydroid-container.service
Requires=waydroid-container.service

[Service]
Type=simple
User=${KIOSK_USER}
Group=${KIOSK_USER}
Environment=XDG_RUNTIME_DIR=/run/user/${KIOSK_UID}
Environment=WAYLAND_DISPLAY=wayland-0
Environment=DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/${KIOSK_UID}/bus
ExecStartPre=/bin/bash -c 'for i in \$(seq 1 30); do [ -S /run/user/${KIOSK_UID}/wayland-0 ] && exit 0; sleep 0.5; done; exit 1'
ExecStart=/usr/bin/waydroid session start
ExecStop=/usr/bin/waydroid session stop
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  systemctl enable waydroid-container.service waydroid-native.service || true
else
  log "7/11 Skipping Waydroid (--skip-waydroid)."
fi

if [[ "$SKIP_RDP" -eq 0 ]]; then
  log "8/11 Configuring loopback-only RDP access (use SSH tunnel on port 3389)..."
  # Block external TCP 3389 via nftables if installed so RDP is reachable only via 127.0.0.1 SSH tunnel.
  if command -v nft >/dev/null 2>&1; then
    cat >/etc/nftables-openskylight-rdp.conf <<'EOF'
table inet openskylight_rdp {
  chain input {
    type filter hook input priority 0; policy accept;
    iif "lo" tcp dport 3389 accept
    tcp dport 3389 drop
  }
}
EOF
    nft -f /etc/nftables-openskylight-rdp.conf || true
    cat >/etc/systemd/system/openskylight-rdp-firewall.service <<'EOF'
[Unit]
Description=Restrict RDP port 3389 to loopback only (SSH tunnel)
After=network-pre.target
Before=network.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/sbin/nft -f /etc/nftables-openskylight-rdp.conf

[Install]
WantedBy=multi-user.target
EOF
    systemctl enable openskylight-rdp-firewall.service || true
  fi
  log "NOTE: Set RDP credentials once via 'grdctl rdp set-credentials <user> <pass>' and 'grdctl rdp enable' inside the GNOME session (or via docs/kiosk-fleet-guide.md)."
else
  log "8/11 Skipping RDP setup (--skip-rdp)."
fi

log "9/11 Installing OpenSkyLight auto-updater, service, and autostart..."
updater_args=(
  --repo "$GITHUB_REPO"
  --channel "$CHANNEL"
  --user "$KIOSK_USER"
  --scope user
)
if [[ -n "$GITHUB_TOKEN" ]]; then
  updater_args+=(--token "$GITHUB_TOKEN")
fi
bash "${SCRIPT_DIR}/install-kiosk-updater.sh" "${updater_args[@]}"

cat >"${USER_UNIT_DIR}/openskylight.service" <<'EOF'
[Unit]
Description=OpenSkyLight Family Kiosk
Wants=whisper-stt.service
After=whisper-stt.service
StartLimitIntervalSec=0

[Service]
Type=simple
WorkingDirectory=/opt/openskylight-current
ExecStart=/opt/openskylight-current/openskylight --ozone-platform=wayland
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
EOF

cat >"${KIOSK_HOME}/.config/autostart/openskylight.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=OpenSkyLight
Comment=Family Calendar Kiosk
Exec=sh -c 'systemctl --user import-environment WAYLAND_DISPLAY DISPLAY XDG_RUNTIME_DIR XDG_SESSION_TYPE; systemctl --user restart openskylight.service'
X-GNOME-Autostart-enabled=true
EOF

log "Staging initial OpenSkyLight release via /usr/local/bin/openskylight-autoupdate (STAGE_ONLY=1)..."
STAGE_ONLY=1 /usr/local/bin/openskylight-autoupdate || log "WARNING: Initial release pull did not complete; re-run sudo /usr/local/bin/openskylight-autoupdate once a GitHub Release is published."

log "10/11 Pre-installing extensions and nightly SQLite backup timer..."
mkdir -p "$EXT_DIR"

install_extension_archive() {
  local src_zip="$1"
  local stamp_repo="${2:-}"
  python3 - "$src_zip" "$EXT_DIR" "$stamp_repo" <<'PY'
import json, os, re, shutil, sys, tempfile, zipfile

zip_path, ext_root, stamp_repo = sys.argv[1], sys.argv[2], sys.argv[3]
id_re = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")

with tempfile.TemporaryDirectory(prefix="osl-ext-install-") as tmp:
    with zipfile.ZipFile(zip_path, "r") as zf:
        for info in zf.infolist():
            name = info.filename.replace("\\", "/")
            if name.startswith("/") or ".." in name.split("/"):
                raise SystemExit(f"Unsafe path in extension archive: {name}")
            target = os.path.realpath(os.path.join(tmp, name))
            if not target.startswith(os.path.realpath(tmp) + os.sep) and target != os.path.realpath(tmp):
                raise SystemExit(f"Zip-Slip attempt blocked: {name}")
            zf.extract(info, tmp)

    entries = [e for e in os.listdir(tmp) if e != "__MACOSX"]
    src_dir = tmp
    if not os.path.isfile(os.path.join(src_dir, "manifest.json")) and len(entries) == 1:
        nested = os.path.join(tmp, entries[0])
        if os.path.isdir(nested) and os.path.isfile(os.path.join(nested, "manifest.json")):
            src_dir = nested

    manifest_path = os.path.join(src_dir, "manifest.json")
    if not os.path.isfile(manifest_path):
        raise SystemExit(f"Extension archive missing manifest.json: {zip_path}")

    with open(manifest_path, "r", encoding="utf-8") as fh:
        manifest = json.load(fh)
    ext_id = str(manifest.get("id") or "")
    if not id_re.match(ext_id):
        raise SystemExit(f"Invalid extension id in manifest.json: {ext_id!r}")
    if stamp_repo and not manifest.get("repo"):
        manifest["repo"] = stamp_repo
        with open(manifest_path, "w", encoding="utf-8") as fh:
            json.dump(manifest, fh, indent=2)
            fh.write("\n")

    dst = os.path.join(ext_root, ext_id)
    if os.path.exists(dst):
        shutil.rmtree(dst)
    shutil.copytree(src_dir, dst)
    print(f"[openskylight-provision] Pre-installed extension: {ext_id} v{manifest.get('version', '?')}")
PY
}

if [[ -n "$EXTENSIONS_CSV" ]]; then
  IFS=',' read -ra REPOS <<<"$EXTENSIONS_CSV"
  for repo in "${REPOS[@]}"; do
    repo="$(printf '%s' "$repo" | xargs)"
    [[ -z "$repo" ]] && continue
    log "Downloading latest release for extension ${repo}..."
    TMP_ZIP="$(mktemp --suffix=.zip)"
    curl_hdrs=(-fsSL -H "Accept: application/vnd.github+json" -H "User-Agent: OpenSkyLight-Provisioner")
    if [[ -n "$GITHUB_TOKEN" ]]; then
      curl_hdrs+=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
    fi
    REL_JSON="$(curl "${curl_hdrs[@]}" "https://api.github.com/repos/${repo}/releases/latest")"
    ZIP_URL="$(python3 -c 'import json,sys; d=json.load(sys.stdin); print(next((a["browser_download_url"] for a in d.get("assets",[]) if a.get("name","").lower().endswith(".zip")), ""))' <<<"$REL_JSON")"
    if [[ -z "$ZIP_URL" ]]; then
      rm -f "$TMP_ZIP"
      echo "ERROR: Latest release for ${repo} has no .zip asset." >&2
      exit 1
    fi
    dl_hdrs=(-fsSL -H "User-Agent: OpenSkyLight-Provisioner")
    if [[ -n "$GITHUB_TOKEN" ]]; then
      dl_hdrs+=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
    fi
    curl "${dl_hdrs[@]}" -o "$TMP_ZIP" "$ZIP_URL"
    install_extension_archive "$TMP_ZIP" "$repo"
    rm -f "$TMP_ZIP"
  done
fi

if [[ -n "$LOCAL_EXTENSIONS_CSV" ]]; then
  IFS=',' read -ra LOCAL_ITEMS <<<"$LOCAL_EXTENSIONS_CSV"
  for item in "${LOCAL_ITEMS[@]}"; do
    item="$(printf '%s' "$item" | xargs)"
    [[ -z "$item" ]] && continue
    if [[ -f "$item" && "$item" == *.zip ]]; then
      install_extension_archive "$item" ""
    elif [[ -d "$item" && -f "${item}/manifest.json" ]]; then
      EXT_ID="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["id"])' "${item}/manifest.json")"
      rm -rf "${EXT_DIR:?}/${EXT_ID}"
      cp -r "$item" "${EXT_DIR}/${EXT_ID}"
      log "Pre-installed local extension directory: ${EXT_ID}"
    else
      echo "ERROR: Invalid --local-extensions entry (expected .zip or dir with manifest.json): $item" >&2
      exit 1
    fi
  done
fi

install -m 0755 "${SCRIPT_DIR}/kiosk-backup.sh" /usr/local/bin/openskylight-backup
cat >"${USER_UNIT_DIR}/openskylight-backup.service" <<'EOF'
[Unit]
Description=Nightly SQLite Backup for OpenSkyLight

[Service]
Type=oneshot
ExecStart=/usr/local/bin/openskylight-backup
EOF

cat >"${USER_UNIT_DIR}/openskylight-backup.timer" <<'EOF'
[Unit]
Description=Nightly OpenSkyLight SQLite Backup Timer

[Timer]
OnCalendar=03:00:00
RandomizedDelaySec=10m
Persistent=true

[Install]
WantedBy=timers.target
EOF

chown -R "${KIOSK_USER}:${KIOSK_USER}" "${KIOSK_HOME}/.config" "${KIOSK_HOME}/.local"
systemctl --user -M "${KIOSK_USER}@" daemon-reload || true
systemctl --user -M "${KIOSK_USER}@" enable openskylight-backup.timer || true
if [[ "$SKIP_WHISPER" -eq 0 ]]; then
  systemctl --user -M "${KIOSK_USER}@" enable whisper-stt.service whisper-stt-watchdog.timer || true
fi

log "11/11 Installing Tailscale, first-boot enrollment, and seal helper..."
if [[ "$SKIP_TAILSCALE" -eq 0 ]] && ! command -v tailscale >/dev/null 2>&1; then
  curl -fsSL https://tailscale.com/install.sh | sh
fi
if [[ "$SKIP_TAILSCALE" -eq 0 ]]; then
  systemctl enable tailscaled || true
fi

install -m 0755 "${SCRIPT_DIR}/kiosk-firstboot.sh" /usr/local/bin/openskylight-firstboot
install -m 0755 "${SCRIPT_DIR}/kiosk-seal.sh" /usr/local/bin/openskylight-seal

cat >/etc/systemd/system/openskylight-firstboot.service <<'EOF'
[Unit]
Description=OpenSkyLight First-Boot Hostname & Tailscale Enrollment
After=network-online.target tailscaled.service
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/openskylight-firstboot

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload

log "Provisioning complete!"
log "Next steps before Clonezilla capture:"
log "  1. If using Waydroid + Paprika, install the Paprika APK once (do NOT sign in)."
log "  2. Reboot and confirm OpenSkyLight, extensions, Whisper STT, and Waydroid launch cleanly."
log "  3. Run: sudo /usr/local/bin/openskylight-seal --yes --user ${KIOSK_USER} --poweroff"
