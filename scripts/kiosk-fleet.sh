#!/usr/bin/env bash
set -euo pipefail

# Workstation CLI for managing a fleet of OpenSkyLight Linux kiosks over Tailscale SSH.
#
# Host inventory file (default: ~/.config/openskylight-fleet/hosts):
#   # hostname       channel  ssh-user
#   skylight-home    beta     dietpi
#   skylight-north   stable   dietpi

HOSTS_FILE="${OPENSKYLIGHT_FLEET_HOSTS:-${XDG_CONFIG_HOME:-${HOME}/.config}/openskylight-fleet/hosts}"
SSH_CMD="${SSH_CMD:-ssh}"
SCP_CMD="${SCP_CMD:-scp}"
SSH_CONNECT_TIMEOUT="${SSH_CONNECT_TIMEOUT:-5}"
DEFAULT_KIOSK_USER="${DEFAULT_KIOSK_USER:-dietpi}"

usage() {
  cat <<'EOF'
Usage: kiosk-fleet.sh <command> [args]

Commands:
  status [target]                 Parallel health table (target: all | canary | <host>)
  logs <host> [service]           Tail logs (service: app | updater | whisper | waydroid)
  update-now [target]             Trigger immediate openskylight-autoupdate on target(s)
  rollback <host>                 Roll back /opt/openskylight-current to /opt/openskylight-prev
  screen <host> [local-port]      Open SSH tunnel to remote 127.0.0.1:3389 (default port: 13389)
  backup-pull [target] [dest-dir] Pull newest SQLite backup (.db.gz) from target(s)
  exec <target> -- <command...>   Run an arbitrary command on target(s)

Inventory file:
  Override with OPENSKYLIGHT_FLEET_HOSTS=/path/to/hosts
  Line format: <hostname> [stable|beta] [kiosk-user]
EOF
}

if [[ $# -lt 1 ]]; then
  usage
  exit 1
fi

CMD="$1"
shift

if [[ "$CMD" == "-h" || "$CMD" == "--help" ]]; then
  usage
  exit 0
fi

load_hosts() {
  local target="${1:-all}"
  if [[ ! -f "$HOSTS_FILE" ]]; then
    echo "ERROR: Hosts file not found: $HOSTS_FILE" >&2
    echo "Create it with lines like: <hostname> stable dietpi" >&2
    exit 1
  fi
  local matched=0
  while IFS= read -r raw || [[ -n "$raw" ]]; do
    local line="${raw%%#*}"
    # trim whitespace
    line="$(printf '%s' "$line" | xargs)"
    [[ -z "$line" ]] && continue
    local h ch u
    read -r h ch u <<<"$line"
    ch="${ch:-stable}"
    u="${u:-$DEFAULT_KIOSK_USER}"
    if [[ "$target" == "all" ]] || [[ "$target" == "canary" && "$ch" == "beta" ]] || [[ "$target" == "$h" ]]; then
      printf '%s\t%s\t%s\n' "$h" "$ch" "$u"
      matched=1
    fi
  done <"$HOSTS_FILE"
  if [[ "$matched" -eq 0 ]]; then
    echo "ERROR: No hosts matched target '$target' in $HOSTS_FILE" >&2
    exit 1
  fi
}

ssh_opts=(-o "ConnectTimeout=${SSH_CONNECT_TIMEOUT}" -o "BatchMode=yes")

case "$CMD" in
  status)
    TARGET="${1:-all}"
    HOSTS_OUT="$(load_hosts "$TARGET")"
    TMP_DIR="$(mktemp -d)"
    trap 'rm -rf "$TMP_DIR"' EXIT

    idx=0
    while IFS=$'\t' read -r host channel user; do
      idx=$((idx + 1))
      out_file="${TMP_DIR}/${idx}.row"
      (
        REMOTE_PY='
import json, os, shutil, subprocess, glob

def sh(cmd):
    try:
        return subprocess.check_output(cmd, text=True, stderr=subprocess.DEVNULL).strip()
    except Exception:
        return "?"

user = os.environ.get("KIOSK_USER", "dietpi")
app_ver = "?"
for p in ["/var/lib/openskylight-updater/current-version"]:
    if os.path.isfile(p):
        app_ver = open(p).read().strip() or "?"
if app_ver == "?":
    cur = os.path.realpath("/opt/openskylight-current")
    if cur and os.path.isdir(cur):
        app_ver = os.path.basename(cur)

failed = "-"
fp = "/var/lib/openskylight-updater/failed-versions"
if os.path.isfile(fp):
    lines = [l.strip() for l in open(fp) if l.strip()]
    if lines:
        failed = ",".join(lines)

def svc_state(unit, scope="user"):
    cmd = ["systemctl", "--user", "-M", f"{user}@", "is-active", unit] if scope == "user" else ["systemctl", "is-active", unit]
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    return r.stdout.strip() or "down"

app_svc = svc_state("openskylight.service", "user")
stt_svc = svc_state("whisper-stt.service", "user")
wd_svc = svc_state("waydroid-container.service", "system")

exts = []
for base in [f"/home/{user}/.config/openskylight/extensions", f"/home/{user}/.config/OpenSkyLight/extensions", f"/home/{user}/.config/Electron/extensions"]:
    if os.path.isdir(base):
        for mf in sorted(glob.glob(os.path.join(base, "*", "manifest.json"))):
            try:
                m = json.load(open(mf))
                exts.append(f"{m.get(\"id\")}@{m.get(\"version\")}")
            except Exception:
                pass
        if exts:
            break

du = shutil.disk_usage("/")
disk_pct = f"{round((du.used / du.total) * 100)}%"
uptime = sh(["uptime", "-p"]).replace("up ", "")
print(f"{app_ver}\t{app_svc}/{stt_svc}/{wd_svc}\t{failed}\t{disk_pct}\t{uptime}\t{\",\".join(exts) or \"-\"}")
'
        if res="$("$SSH_CMD" "${ssh_opts[@]}" "root@${host}" "KIOSK_USER='${user}' python3 -c $(printf '%q' "$REMOTE_PY")" 2>/dev/null)"; then
          IFS=$'\t' read -r ver svcs failed disk up exts <<<"$res"
          printf '%s\t%s\tonline\t%s\t%s\t%s\t%s\t%s\t%s\n' "$host" "$channel" "$ver" "$svcs" "$failed" "$disk" "$up" "$exts" >"$out_file"
        else
          printf '%s\t%s\toffline\t-\t-\t-\t-\t-\t-\n' "$host" "$channel" >"$out_file"
        fi
      ) &
    done <<<"$HOSTS_OUT"
    wait

    printf '%-18s %-7s %-8s %-10s %-24s %-10s %-6s %-14s %s\n' \
      "HOST" "CHANNEL" "STATE" "VERSION" "APP/STT/WAYDROID" "FAILED" "DISK" "UPTIME" "EXTENSIONS"
    for f in "$TMP_DIR"/*.row; do
      [[ -f "$f" ]] || continue
      IFS=$'\t' read -r host ch state ver svcs failed disk up exts <"$f"
      printf '%-18s %-7s %-8s %-10s %-24s %-10s %-6s %-14s %s\n' \
        "$host" "$ch" "$state" "$ver" "$svcs" "$failed" "$disk" "$up" "$exts"
    done
    ;;

  logs)
    HOST="${1:?Usage: kiosk-fleet.sh logs <host> [app|updater|whisper|waydroid]}"
    SVC="${2:-app}"
    entry="$(load_hosts "$HOST" | head -n 1)"
    IFS=$'\t' read -r _host _ch user <<<"$entry"
    case "$SVC" in
      app)
        "$SSH_CMD" -t "root@${HOST}" "systemctl --user -M '${user}@' status openskylight.service --no-pager; journalctl _UID=\$(id -u '${user}') -u openskylight.service -n 100 -f"
        ;;
      updater)
        "$SSH_CMD" -t "root@${HOST}" "journalctl -u openskylight-autoupdate.service -n 100 -f"
        ;;
      whisper)
        "$SSH_CMD" -t "root@${HOST}" "journalctl _UID=\$(id -u '${user}') -u whisper-stt.service -n 100 -f"
        ;;
      waydroid)
        "$SSH_CMD" -t "root@${HOST}" "journalctl -u waydroid-container.service -u waydroid-native.service -n 100 -f"
        ;;
      *)
        echo "ERROR: Unknown service '$SVC' (expected: app, updater, whisper, waydroid)" >&2
        exit 1
        ;;
    esac
    ;;

  update-now)
    TARGET="${1:-canary}"
    HOSTS_OUT="$(load_hosts "$TARGET")"
    while IFS=$'\t' read -r host ch _user; do
      echo "=== Updating ${host} (${ch}) ==="
      "$SSH_CMD" "${ssh_opts[@]}" "root@${host}" "/usr/local/bin/openskylight-autoupdate"
    done <<<"$HOSTS_OUT"
    ;;

  rollback)
    HOST="${1:?Usage: kiosk-fleet.sh rollback <host>}"
    entry="$(load_hosts "$HOST" | head -n 1)"
    IFS=$'\t' read -r _host _ch user <<<"$entry"
    "$SSH_CMD" "${ssh_opts[@]}" "root@${HOST}" bash -s -- "$user" <<'REMOTE'
set -euo pipefail
KUSER="$1"
if [[ ! -L /opt/openskylight-prev ]]; then
  echo "ERROR: /opt/openskylight-prev does not exist." >&2
  exit 1
fi
PREV="$(readlink -f /opt/openskylight-prev)"
ln -sfn "$PREV" /opt/openskylight-current.tmp
mv -Tf /opt/openskylight-current.tmp /opt/openskylight-current
basename "$PREV" > /var/lib/openskylight-updater/current-version
systemctl --user -M "${KUSER}@" restart openskylight.service
echo "Rolled back to $(basename "$PREV"); service is $(systemctl --user -M "${KUSER}@" is-active openskylight.service)"
REMOTE
    ;;

  screen)
    HOST="${1:?Usage: kiosk-fleet.sh screen <host> [local-port]}"
    LOCAL_PORT="${2:-13389}"
    echo "Tunneling ${HOST} loopback RDP (127.0.0.1:3389) -> localhost:${LOCAL_PORT}"
    echo "Connect your RDP client (Remmina/FreeRDP) to: 127.0.0.1:${LOCAL_PORT}"
    echo "Press Ctrl+C to close tunnel."
    exec "$SSH_CMD" -N -L "${LOCAL_PORT}:127.0.0.1:3389" "root@${HOST}"
    ;;

  backup-pull)
    TARGET="${1:-all}"
    DEST_ROOT="${2:-./kiosk-backups}"
    HOSTS_OUT="$(load_hosts "$TARGET")"
    while IFS=$'\t' read -r host _ch user; do
      dest_dir="${DEST_ROOT}/${host}"
      mkdir -p "$dest_dir"
      latest="$("$SSH_CMD" "${ssh_opts[@]}" "root@${host}" "ls -1t /home/${user}/.local/share/openskylight-backups/openskylight-*.db.gz 2>/dev/null | head -n 1 || true")"
      if [[ -z "$latest" ]]; then
        echo "${host}: no backups found"
        continue
      fi
      echo "Pulling ${host}:${latest} -> ${dest_dir}/"
      "$SCP_CMD" "root@${host}:${latest}" "${dest_dir}/"
    done <<<"$HOSTS_OUT"
    ;;

  exec)
    TARGET="${1:?Usage: kiosk-fleet.sh exec <target> -- <command...>}"
    shift
    if [[ "${1:-}" == "--" ]]; then shift; fi
    if [[ $# -lt 1 ]]; then
      echo "ERROR: Missing command to execute." >&2
      exit 1
    fi
    REMOTE_CMD="$*"
    HOSTS_OUT="$(load_hosts "$TARGET")"
    while IFS=$'\t' read -r host ch _user; do
      echo "=== ${host} (${ch}) ==="
      "$SSH_CMD" "${ssh_opts[@]}" "root@${host}" "$REMOTE_CMD"
    done <<<"$HOSTS_OUT"
    ;;

  *)
    echo "ERROR: Unknown command '$CMD'" >&2
    usage
    exit 1
    ;;
esac
