# Kiosk Fleet Flashing & Maintenance Guide

This guide covers building a single golden DietPi x86_64 disk image, cloning it across multiple identical laptops with Clonezilla, enrolling each kiosk onto Tailscale SSH with zero key expiry, and maintaining the fleet remotely.

## 1. Tailscale Setup (One-Time)

1. Open the Tailscale Admin Console → **Access Controls** and apply the rules from [tailscale-acl.example.json](tailscale-acl.example.json):
   - `tag:skylight` is owned by `autogroup:owner`.
   - Tagged devices **never expire** their keys.
   - Only `autogroup:owner` can reach `tag:skylight` (Tailscale SSH on port `22`, plus optional Phone Companion port `8420`).
   - Kiosks **cannot** initiate connections to your personal machines or to each other.
   - Adjust `users` in the `ssh` section if your kiosk username differs from the default.
2. During flashing weekend, create **one reusable, pre-authorized auth key** tagged `tag:skylight` (set a short expiration, e.g., 7 days). **Revoke it** once all laptops are enrolled.

## 2. Build the Golden Laptop (#1)

Start with a fresh **DietPi x86_64 UEFI** install on Laptop #1 connected to Ethernet or Wi-Fi, clone this repo, and run `kiosk-provision.sh`:

```bash
sudo bash scripts/kiosk-provision.sh \
  --repo <owner>/OpenSkyLight \
  --user <kiosk-user> \
  --channel stable \
  --extensions <owner>/openskylight-family-hub,<owner>/openskylight-gospel-library \
  --local-extensions /path/to/video-calling.zip
```

What this installs and configures:
- **Desktop & Kiosk Hardening:** `gdm3` autologin to GNOME Wayland, `NetworkManager`, `kiosk-topbar@openskylight` GNOME Shell 48 extension (hidden top bar, floating return/OSK pill, `raise-waydroid` watcher), `dconf` kiosk defaults (no idle sleep/lock, automatic timezone, location enabled, OSK enabled), `logind` lid-switch ignore, `journald` `200M` cap, and security-only `unattended-upgrades` (`04:00` reboot when required).
- **OpenSkyLight + Auto-Update:** `openskylight.service`, autostart entry, `openskylight-autoupdate.timer` (`03:30` with SHA-256 verification and automatic rollback), and all pre-installed extensions under `~/.config/OpenSkyLight/extensions/` (preserved across sealing and auto-updated every 6 hours if they carry a GitHub `repo`).
- **Voice Dictation:** Local `whisper.cpp` server (`/opt/whisper-cpp`, `ggml-small.en-q5_1.bin`), `whisper-stt.service`, and 2-minute watchdog timer.
- **Waydroid + Recipes:** Waydroid container + `waydroid-native.service` + `/usr/local/bin/waydroid-kiosk-ctl`.
- **Backups:** `openskylight-backup.timer` (nightly `03:00` online SQLite backup, gzipped, 7-day rolling retention).
- **Loopback RDP:** `gnome-remote-desktop` with port `3389` restricted to `127.0.0.1` via nftables (reachable only through an SSH tunnel).
- **Tailscale:** Installed and enabled, left logged out for per-laptop enrollment.

### Manual Golden Steps (Before Sealing)
1. **Waydroid APK (optional):** If using Paprika, install the APK into Waydroid once — **do not sign into any account**.
2. **Loopback RDP credentials (optional):** Inside the GNOME session, configure `grdctl rdp set-credentials <user> <password>` and `grdctl rdp enable`.
3. **Smoke test:** Reboot once and verify OpenSkyLight opens fullscreen with your pre-installed extensions visible, Whisper dictation responds, and Recipes launches cleanly.

## 3. Seal & Capture Golden Image

*(Optional)* Pre-save Wi-Fi networks you want baked into the image (even if you aren't in range of them yet):

```bash
sudo nmcli connection add type wifi \
  con-name "DemoWiFi" \
  ssid "DemoWiFi" \
  wifi-sec.key-mgmt wpa-psk \
  wifi-sec.psk "your-wifi-password" \
  connection.autoconnect yes
```

Run `kiosk-seal.sh` on Laptop #1 right before imaging. It strips machine IDs, SSH host keys, Tailscale state, databases, and logs **while preserving pre-installed extension bundles** under `~/.config/OpenSkyLight/extensions/`:

```bash
# Default: wipes all saved Wi-Fi profiles
sudo /usr/local/bin/openskylight-seal --yes --user <kiosk-user> --poweroff

# Keep specific Wi-Fi profiles (strips hardware MAC/BSSID fields for cloning)
sudo /usr/local/bin/openskylight-seal --yes --user <kiosk-user> --keep-wifi "DemoWiFi,HomeWiFi" --poweroff

# Or keep all saved Wi-Fi profiles
sudo /usr/local/bin/openskylight-seal --yes --user <kiosk-user> --keep-wifi --poweroff
```

Boot **Clonezilla Live USB** and save the disk image (e.g. `openskylight-golden-v1`) onto a fast USB SSD.

## 4. Flash & Enroll Each Laptop (~3 min flash + 1 min enroll)

1. Restore `openskylight-golden-v1` onto each laptop with Clonezilla Live USB.
2. On first boot (connected to Ethernet or Wi-Fi), enroll it in one of two ways:
   - **Drop-in file (zero typing):** Place `openskylight-enroll.env` on `/boot/efi/` (FAT32 partition, editable from any computer):
     ```bash
     KIOSK_HOSTNAME="skylight-kitchen"
     TAILSCALE_AUTHKEY="tskey-auth-XXXX"
     TAILSCALE_TAGS="tag:skylight"
     UPDATE_CHANNEL="stable"   # use "beta" on your canary kiosk
     ```
     `openskylight-firstboot.service` runs automatically on boot, sets the hostname & update channel, joins Tailscale with `--ssh`, shreds the file, and disables itself.
   - **Manual CLI:**
     ```bash
     sudo /usr/local/bin/openskylight-firstboot \
       --hostname skylight-kitchen \
       --authkey tskey-auth-XXXX \
       --channel stable
     ```
3. Revoke the reusable Tailscale auth key in the Admin Console once all laptops show up online.

## 5. Family Handoff Checklist

1. Plug in the laptop and power on.
2. Open **Settings → Wi-Fi** (GNOME Settings) and join the family's home Wi-Fi.
3. Confirm the clock automatically picks up their timezone.
4. Scan the **Phone Companion QR code** in Settings to connect calendars and Family Hub.

## 6. Day-2 Fleet Management (`scripts/kiosk-fleet.sh`)

Create your local, private host inventory at `~/.config/openskylight-fleet/hosts`:

```text
# hostname          channel  user
skylight-canary     beta     dietpi
skylight-family-a   stable   dietpi
skylight-family-b   stable   dietpi
```

Common commands from your workstation:

```bash
# Parallel health check across all kiosks (version, services, failed updates, disk, extensions)
./scripts/kiosk-fleet.sh status

# Tail logs for a kiosk (app | updater | whisper | waydroid)
./scripts/kiosk-fleet.sh logs skylight-family-a app

# Test a prerelease on canary first, then update everyone else
./scripts/kiosk-fleet.sh update-now canary
./scripts/kiosk-fleet.sh update-now all

# Instant rollback to previous release
./scripts/kiosk-fleet.sh rollback skylight-family-a

# Remote screen view (tunnels loopback RDP to localhost:13389)
./scripts/kiosk-fleet.sh screen skylight-family-a

# Pull latest nightly SQLite backups locally
./scripts/kiosk-fleet.sh backup-pull all ./kiosk-backups

# Run maintenance command across canary or all kiosks
./scripts/kiosk-fleet.sh exec canary -- "df -h /"
```
