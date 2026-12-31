# OpenSkyLight — Shared Agent Guidelines

These rules apply to every AI coding session working in this repository.

## 1. Public Repository Privacy & Security Policy

This repository is a **public GitHub fork**. Treat **every committed file** (source, tests, scripts, docs, comments, commit messages) as publicly visible.

**Never commit:**
- Real names, family names, surnames, or personal household names (use neutral placeholders like `Alex`, `The Smiths`, `Alex's Family`, `Smith Family`).
- Personal server URLs, DDNS domains (e.g. `duckdns.org`), Tailscale IPs, or private LAN hostnames. Use `example.com` / empty string `''` defaults in code and store real endpoints only in the kiosk's local SQLite settings or environment variables.
- Real invite codes, API keys, OAuth secrets, bearer tokens, passwords, private keys, or `.env` files (use obvious fakes like `FAMILY-2026` in tests/specs/placeholders).
- Absolute local filesystem paths containing a username (e.g. `/home/<user>/...`) — use relative markdown links inside the repo.
- Live databases (`*.db`), user media directories, or screenshots containing real family data.

**Mandatory pre-commit audit:** Before committing or pushing, run a quick grep across all staged/modified files (`git diff --cached` and new files) to check for personal names, domains, IPs, emails, tokens, and `/home/` paths.

## 2. Multi-Agent Git Workflow (Worktrees + Branches)

Multiple agent sessions may work on OpenSkyLight concurrently. **Do not** edit directly on a shared `main` working tree when parallel work is in progress, and **do not** deploy by `scp`-ing tarballs.

1. Create an isolated feature branch & worktree for your task:
   ```bash
   git fetch origin
   git worktree add ../OpenSkyLight-<task> -b feat/<task> origin/main
   ```
   *(If you are already inside a dedicated branch/worktree, stay on it.)*
2. Work, test (`npm run typecheck && npm run build`), run your privacy grep audit, and commit cleanly on your feature branch.
3. Integrate with `main`:
   ```bash
   git fetch origin
   git rebase origin/main   # resolve any merge conflicts cleanly via git
   ```
   Then fast-forward merge into `main` and push:
   ```bash
   git push origin main
   ```
4. Remove temporary worktrees once merged:
   ```bash
   git worktree remove ../OpenSkyLight-<task>
   ```

## 3. Deploying to a Kiosk (GitHub Pull, No Tarballs)

After pushing to `origin/main`, deploy to the kiosk via `git pull` instead of `scp`-ing tarballs:

```bash
KIOSK_SSH=root@<kiosk-host> \
KIOSK_USER=<kiosk-user> \
KIOSK_DIR=/opt/openskylight \
KIOSK_NODE_BIN=<optional-node-bin-dir> \
./scripts/deploy-kiosk.sh
```

What `scripts/deploy-kiosk.sh` does on the kiosk:
- Acquires an exclusive remote lock (`/tmp/openskylight-deploy.lock` via `flock`) so simultaneous deploys queue cleanly instead of colliding
- Runs `git fetch origin main && git pull --ff-only origin main`
- Runs `npm ci` **only if** `package-lock.json` changed (needed because `postinstall` rebuilds `better-sqlite3` for Electron's ABI)
- Runs `npm run build` and `npm test` (set `SKIP_TESTS=1` only if already verified on the same target)
- Restarts `openskylight.service` and verifies it is `active`

**Important:**
- When multiple parallel agents deploy, install/update extensions, or run screenshot validation against a shared kiosk, serialize access using a local kiosk queue/lease (documented in your machine-local parent `AGENTS.md`).
- Never overwrite a kiosk's live SQLite DB (`openskylight.db`). Screenshot scripts must always run with an isolated temp `OSL_USER_DATA`.
- Keep machine-local SSH hosts, node paths, and real server URLs outside this repository (e.g. in your shell environment or a parent-directory local `AGENTS.md`).

## 4. Kiosk Fleet Architecture, Flashing & Auto-Update

Production kiosks are identical **Linux x86_64 UEFI laptops** running **DietPi (Debian 13 Trixie)** with `gdm3` autologin into **GNOME Wayland** and `NetworkManager`. See [docs/kiosk-fleet-guide.md](docs/kiosk-fleet-guide.md), [docs/kiosk-auto-update.md](docs/kiosk-auto-update.md), and [docs/tailscale-acl.example.json](docs/tailscale-acl.example.json) for full runbooks.

### Runtime Layout on Each Kiosk
- **`openskylight.service`:** Runs as a **`systemd --user` service** (not a system unit), managed remotely with `systemctl --user -M <user>@`.
- **Packaged vs. dev `userData`:** Packaged builds store data in `~/.config/OpenSkyLight/` (`openskylight.db`, `extensions/`, `last-healthy-boot.json`). Dev checkouts use `~/.config/Electron/`. `scripts/install-kiosk-updater.sh --configure-service` automatically preserves an existing `.config/Electron/openskylight.db` via `Environment=OSL_USER_DATA=...` and preserves trailing `--*` flags (e.g. `--ozone-platform=wayland`).
- **GNOME Shell 48 extension:** [kiosk/gnome-shell/kiosk-topbar@openskylight/](kiosk/gnome-shell/kiosk-topbar@openskylight/) hides the GNOME top bar, renders the floating return/OSK pill over auxiliary apps, and watches `$XDG_RUNTIME_DIR/raise-waydroid` to raise Waydroid or extension windows.
- **Companion services:** Local `whisper.cpp` STT (`whisper-stt.service` + 2-minute `whisper-stt-watchdog.timer`), Waydroid (`waydroid-container.service` + `waydroid-native.service` + `/usr/local/bin/waydroid-kiosk-ctl`), loopback-only `gnome-remote-desktop` (port `3389` restricted to `lo` via nftables, reached only over SSH tunnel), and nightly online SQLite backups (`openskylight-backup.timer`, `03:00`, 7-day rolling retention).
- **Kiosk hardening:** `logind` ignores lid-switch and idle sleep, `dconf` disables screen lock/idle blanking and enables automatic timezone/location + OSK, `journald` is capped at `200M`, and `unattended-upgrades` applies Debian security patches only (rebooting at `04:00` if required).

### CI, Releases & Auto-Update
- **Linux-only CI & Release:** [.github/workflows/ci.yml](.github/workflows/ci.yml) and [.github/workflows/release.yml](.github/workflows/release.yml) run on `ubuntu-latest` only. Pushing a `v*` tag matching `package.json` builds and smoke-tests (`scripts/e2e-packaged.mjs`) the Linux x64 app, then attaches `openskylight-linux-x64.tar.gz`, `openskylight-linux-x64.tar.gz.sha256`, and `*.deb` to the GitHub Release. Tags containing `-` (e.g. `v0.9.0-beta.1`) publish as **prereleases** for `beta` canary kiosks only.
- **Core auto-updater:** [scripts/kiosk-autoupdate.sh](scripts/kiosk-autoupdate.sh) runs nightly (`03:30`, `RandomizedDelaySec=20m`), verifies SHA-256, swaps `/opt/openskylight-current` atomically (saving `/opt/openskylight-prev`), restarts `openskylight.service`, verifies `<userData>/last-healthy-boot.json` (version + fresh timestamp), and **auto-rolls back** on failure while recording the version in `/var/lib/openskylight-updater/failed-versions`.
- **Boot health version:** Unpackaged dev runs report `package.json`'s version (not Electron's runtime version) via `resolveAppVersion()` in `src/main/services/bootHealth.ts`.
- **Extension auto-update:** Enabled by default (`settings.autoUpdateExtensions`). Checks every 6 hours, backs up the previous extension folder, and rolls back automatically if the updated extension throws during `activate()`.

### Golden-Image Flashing & Fleet Maintenance
1. **Provision Laptop #1:** [scripts/kiosk-provision.sh](scripts/kiosk-provision.sh) installs the full kiosk stack, pulls the initial OpenSkyLight release, and pre-installs extensions via `--extensions <owner/repo,...>` (GitHub Release `.zip`, stamped with `repo` in `manifest.json` so auto-updates work on a fresh DB) and `--local-extensions <path1,path2,...>` (local dir or `.zip`).
2. **Seal before imaging:** [scripts/kiosk-seal.sh](scripts/kiosk-seal.sh) (`--yes`) strips machine IDs, SSH host keys, Tailscale state, databases, backups, and histories while **preserving** pre-installed `<userData>/extensions/`. Pass `--keep-wifi` (or `--keep-wifi "NetA,NetB"`) to retain saved NetworkManager Wi-Fi profiles with hardware-specific `mac-address=`/`seen-bssids=` stripped and `0600` permissions enforced.
3. **Clone & enroll:** Capture once with Clonezilla Live USB and restore onto each identical laptop. On first boot, [scripts/kiosk-firstboot.sh](scripts/kiosk-firstboot.sh) regenerates SSH host keys, sets the unique hostname and `beta`/`stable` channel, joins Tailscale with `--advertise-tags=tag:skylight --ssh` (key expiry disabled, strictly isolated via ACL so kiosks cannot reach personal devices or each other), shreds the enrollment file, and disables itself.
4. **Day-2 ops:** [scripts/kiosk-fleet.sh](scripts/kiosk-fleet.sh) reads a local, uncommitted host list (`~/.config/openskylight-fleet/hosts`) to run `status`, `logs`, `update-now`, `rollback`, `screen` (SSH tunnel to `127.0.0.1:3389`), `backup-pull`, and `exec` over Tailscale SSH.

**Important:** Whenever modifying kiosk scripts, update their unit tests (`tests/unit/kioskUpdater.test.ts` and `tests/unit/kioskFleet.test.ts`, both wrapped in `describe.skipIf(process.platform === 'win32')` for bash tests) and keep `scripts/e2e-packaged.mjs` passing on Linux CI.
