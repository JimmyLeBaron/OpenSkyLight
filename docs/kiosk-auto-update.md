# Kiosk Auto-Update Guide (Linux x86_64)

OpenSkyLight supports hands-free overnight updates with automatic rollback across Linux x86_64 kiosks (such as DietPi laptops) and automatic updates with rollback for installed extensions.

## How It Works

### Core App (systemd timer + atomic symlink swap)
1. Pushing a version tag (`v0.8.1`, `v0.9.0-beta.1`) triggers `.github/workflows/release.yml`.
2. GitHub Actions builds and smoke-tests the Linux x86_64 package (`dist/linux-unpacked`), then publishes:
   - `openskylight-linux-x64.tar.gz`
   - `openskylight-linux-x64.tar.gz.sha256`
   - `*.deb`
3. Tags containing `-` (e.g. `v0.9.0-beta.1`) publish as **prereleases**, so only `beta` canary kiosks install them.
4. On each kiosk, `openskylight-autoupdate.timer` runs nightly at `03:30` (with up to 20 minutes random jitter):
   - Verifies the downloaded tarball against `openskylight-linux-x64.tar.gz.sha256`.
   - Extracts to `/opt/openskylight-releases/<version>` and atomically flips `/opt/openskylight-current` (saving the old path in `/opt/openskylight-prev`).
   - Restarts `openskylight.service` (via `systemctl --user -M <user>@` when `SERVICE_SCOPE=user`, the default, or `systemctl` when `SERVICE_SCOPE=system`) and waits for both `is-active` and `last-healthy-boot.json` (checked under `~/.config/OpenSkyLight/` and `~/.config/Electron/`, or an explicit `BOOT_MARKER_PATH`) to confirm the new version rendered after the restart, followed by a brief stability check.
   - On failure, records the version in `/var/lib/openskylight-updater/failed-versions`, rolls `/opt/openskylight-current` back to the previous release, restarts the service, and removes the broken release directory.
   - On success, prunes older release directories while keeping both current and previous versions.

### Extensions
- Enabled by default via **Settings → Extensions → Auto-update extensions** (also available in the Phone Companion app).
- Every 6 hours (starting 2 minutes after launch), OpenSkyLight checks installed extensions with a GitHub repo for newer releases.
- Before installing an update, the existing extension folder is moved to a temporary backup directory. If the updated extension fails to load in `activate()`, OpenSkyLight restores the previous version, reloads it, and skips retrying that broken version until a newer version is published.

## Releasing a New Version

> **Fork setup note:** GitHub disables Actions on forks until enabled once. Open your repository's **Actions** tab and enable workflows before pushing your first `v*` tag.

1. Bump `"version"` in `package.json` (and lockfile if desired), commit, and push `main`.
2. Tag and push:
   - Canary prerelease (`beta` channel only):
     ```bash
     git tag v0.8.1-beta.1 && git push origin v0.8.1-beta.1
     ```
   - Stable release (all kiosks):
     ```bash
     git tag v0.8.1 && git push origin v0.8.1
     ```

## Provisioning a Kiosk

Run on each kiosk (requires `curl`, `tar`, `sha256sum`, `flock`, `python3`, and `systemd`):

```bash
# Canary kiosk (receives prereleases + stable releases)
sudo bash scripts/install-kiosk-updater.sh \
  --repo <owner>/OpenSkyLight \
  --channel beta \
  --user <kiosk-user> \
  --configure-service

# Standard kiosks (stable releases only)
sudo bash scripts/install-kiosk-updater.sh \
  --repo <owner>/OpenSkyLight \
  --channel stable \
  --user <kiosk-user> \
  --configure-service
```

> If your repository is private, pass `--token <fine-grained-read-token>` so `/etc/openskylight-updater.env` is stored with mode `0600`.

Note: `--scope` defaults to `user` (matching `~/.config/systemd/user/openskylight.service`). Pass `--scope system` if your kiosk runs a system-level unit under `/etc/systemd/system/`. `--configure-service` backs up the unit file, preserves any trailing `--*` flags (such as `--ozone-platform=wayland`), updates `ExecStart` to `/opt/openskylight-current/openskylight`, and automatically adds `Environment=OSL_USER_DATA=~/.config/Electron` (plus `BOOT_MARKER_PATH`) if an existing dev database is detected under `~/.config/Electron/openskylight.db` with no database yet under `~/.config/OpenSkyLight/`.

## Operations & Troubleshooting

- **Trigger an update immediately:**
  ```bash
  sudo /usr/local/bin/openskylight-autoupdate
  ```
- **Inspect logs:**
  ```bash
  journalctl -u openskylight-autoupdate.service -n 100 --no-pager
  ```
- **Check active & previous versions:**
  ```bash
  ls -l /opt/openskylight-current /opt/openskylight-prev
  cat /var/lib/openskylight-updater/failed-versions 2>/dev/null || true
  ```
- **Manual rollback:**
  ```bash
  sudo ln -sfn "$(readlink -f /opt/openskylight-prev)" /opt/openskylight-current.tmp
  sudo mv -Tf /opt/openskylight-current.tmp /opt/openskylight-current
  sudo systemctl restart openskylight.service
  ```
- **Retry a previously failed version:** Remove its line from `/var/lib/openskylight-updater/failed-versions` and re-run `/usr/local/bin/openskylight-autoupdate`.
