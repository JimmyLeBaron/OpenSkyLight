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
