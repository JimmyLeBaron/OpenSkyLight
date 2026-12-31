import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'

const BACKUP_SCRIPT = resolve('scripts/kiosk-backup.sh')
const FIRSTBOOT_SCRIPT = resolve('scripts/kiosk-firstboot.sh')
const FLEET_SCRIPT = resolve('scripts/kiosk-fleet.sh')
const SEAL_SCRIPT = resolve('scripts/kiosk-seal.sh')

describe.skipIf(process.platform === 'win32')('kiosk fleet scripts', () => {
  const temps: string[] = []
  const mkTmp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'osl-fleet-test-'))
    temps.push(dir)
    return dir
  }

  afterEach(() => {
    while (temps.length > 0) {
      rmSync(temps.pop()!, { recursive: true, force: true })
    }
  })

  it('kiosk-backup.sh creates valid gzipped SQLite backups and retains newest KEEP_COUNT', () => {
    const root = mkTmp()
    const dataDir = join(root, 'data')
    const backupDir = join(root, 'backups')
    mkdirSync(dataDir, { recursive: true })
    const dbPath = join(dataDir, 'openskylight.db')

    // Build a real SQLite DB using python3 sqlite3 (always available on Linux CI & DietPi)
    const init = spawnSync(
      'python3',
      [
        '-c',
        `import sqlite3, sys; c=sqlite3.connect(sys.argv[1]); c.execute("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)"); c.execute("INSERT INTO notes (body) VALUES ('hello')"); c.commit(); c.close()`,
        dbPath
      ],
      { encoding: 'utf8' }
    )
    expect(init.status).toBe(0)

    for (let i = 0; i < 9; i++) {
      const res = spawnSync('bash', [BACKUP_SCRIPT], {
        env: {
          ...process.env,
          DATA_DIR: dataDir,
          BACKUP_DIR: backupDir,
          KEEP_COUNT: '7'
        },
        encoding: 'utf8'
      })
      expect(res.status, res.stderr).toBe(0)
    }

    const archives = readdirSync(backupDir).filter((f) => f.endsWith('.db.gz')).sort()
    expect(archives).toHaveLength(7)

    // Verify newest archive decompresses to a valid SQLite database containing our row
    const raw = gunzipSync(readFileSync(join(backupDir, archives[archives.length - 1])))
    const restoredPath = join(root, 'restored.db')
    writeFileSync(restoredPath, raw)
    const verify = spawnSync(
      'python3',
      [
        '-c',
        `import sqlite3, sys; c=sqlite3.connect(sys.argv[1]); print(c.execute("SELECT body FROM notes").fetchone()[0]); c.close()`,
        restoredPath
      ],
      { encoding: 'utf8' }
    )
    expect(verify.status).toBe(0)
    expect(verify.stdout.trim()).toBe('hello')
  })

  it('kiosk-firstboot.sh enrolls hostname, channel, Tailscale SSH, removes auth key file, and disables itself', () => {
    const root = mkTmp()
    const logFile = join(root, 'calls.log')
    const enrollFile = join(root, 'enroll.env')
    const updaterEnv = join(root, 'updater.env')
    const sshDir = join(root, 'ssh')
    mkdirSync(sshDir, { recursive: true })
    writeFileSync(join(sshDir, 'ssh_host_ed25519_key'), 'dummy', 'utf8')

    writeFileSync(updaterEnv, 'GITHUB_REPO="example/OpenSkyLight"\nCHANNEL="stable"\n', 'utf8')
    writeFileSync(
      enrollFile,
      [
        'KIOSK_HOSTNAME="skylight-canary"',
        'TAILSCALE_AUTHKEY="tskey-auth-test-only"',
        'TAILSCALE_TAGS="tag:skylight"',
        'UPDATE_CHANNEL="beta"'
      ].join('\n') + '\n',
      'utf8'
    )

    const mkStub = (name: string): string => {
      const p = join(root, name)
      writeFileSync(p, `#!/usr/bin/env bash\nprintf '${name}: %s\\n' "$*" >>"${logFile}"\n`, 'utf8')
      chmodSync(p, 0o755)
      return p
    }

    const hostnamectl = mkStub('hostnamectl')
    const tailscale = mkStub('tailscale')
    const systemctl = mkStub('systemctl')

    // Missing enrollment file should exit 0 without touching anything
    const noop = spawnSync('bash', [FIRSTBOOT_SCRIPT], {
      env: {
        ...process.env,
        ENROLL_FILE: join(root, 'missing.env'),
        UPDATER_ENV: updaterEnv,
        SSH_HOST_KEY_DIR: sshDir,
        HOSTNAMECTL_CMD: hostnamectl,
        TAILSCALE_CMD: tailscale,
        SYSTEMCTL_CMD: systemctl
      },
      encoding: 'utf8'
    })
    expect(noop.status).toBe(0)
    expect(existsSync(logFile)).toBe(false)

    // Real enrollment file runs all steps and deletes itself
    const res = spawnSync('bash', [FIRSTBOOT_SCRIPT], {
      env: {
        ...process.env,
        ENROLL_FILE: enrollFile,
        UPDATER_ENV: updaterEnv,
        SSH_HOST_KEY_DIR: sshDir,
        HOSTNAMECTL_CMD: hostnamectl,
        TAILSCALE_CMD: tailscale,
        SYSTEMCTL_CMD: systemctl
      },
      encoding: 'utf8'
    })
    expect(res.status, res.stderr).toBe(0)
    expect(existsSync(enrollFile)).toBe(false)
    expect(readFileSync(updaterEnv, 'utf8')).toContain('CHANNEL="beta"')

    const calls = readFileSync(logFile, 'utf8')
    expect(calls).toContain('hostnamectl: set-hostname skylight-canary')
    expect(calls).toContain('tailscale: up --authkey=tskey-auth-test-only --hostname=skylight-canary --advertise-tags=tag:skylight --ssh')
    expect(calls).toContain('systemctl: disable openskylight-firstboot.service')
  })

  it('kiosk-fleet.sh filters targets and formats status table cleanly', () => {
    const root = mkTmp()
    const hostsFile = join(root, 'hosts')
    const sshLog = join(root, 'ssh.log')
    const fakeSsh = join(root, 'fake-ssh')

    writeFileSync(
      hostsFile,
      [
        '# test fleet',
        'skylight-canary beta kioskuser',
        'skylight-alpha stable kioskuser'
      ].join('\n') + '\n',
      'utf8'
    )

    writeFileSync(
      fakeSsh,
      `#!/usr/bin/env bash
printf '%s\\n' "$*" >>"${sshLog}"
printf '0.8.0\\tactive/active/active\\t-\\t12%%\\t2 days\\tfamily-hub@1.3.1\\n'
`,
      'utf8'
    )
    chmodSync(fakeSsh, 0o755)

    const statusRes = spawnSync('bash', [FLEET_SCRIPT, 'status'], {
      env: {
        ...process.env,
        OPENSKYLIGHT_FLEET_HOSTS: hostsFile,
        SSH_CMD: fakeSsh
      },
      encoding: 'utf8'
    })
    expect(statusRes.status, statusRes.stderr).toBe(0)
    expect(statusRes.stdout).toContain('HOST')
    expect(statusRes.stdout).toContain('skylight-canary')
    expect(statusRes.stdout).toContain('skylight-alpha')
    expect(statusRes.stdout).toContain('family-hub@1.3.1')

    writeFileSync(sshLog, '', 'utf8')
    const execCanary = spawnSync('bash', [FLEET_SCRIPT, 'exec', 'canary', '--', 'uptime'], {
      env: {
        ...process.env,
        OPENSKYLIGHT_FLEET_HOSTS: hostsFile,
        SSH_CMD: fakeSsh
      },
      encoding: 'utf8'
    })
    expect(execCanary.status, execCanary.stderr).toBe(0)
    const logged = readFileSync(sshLog, 'utf8')
    expect(logged).toContain('root@skylight-canary')
    expect(logged).not.toContain('root@skylight-alpha')
  })

  it('kiosk-seal.sh --keep-wifi filters profiles, strips MAC/BSSID fields, and keeps 0600 permissions', () => {
    const root = mkTmp()
    const nmDir = join(root, 'nm')
    mkdirSync(nmDir, { recursive: true })

    const demoPath = join(nmDir, 'DemoWiFi.nmconnection')
    const otherPath = join(nmDir, 'OldHome.nmconnection')

    writeFileSync(
      demoPath,
      [
        '[connection]',
        'id=DemoWiFi',
        'type=wifi',
        '[wifi]',
        'ssid=DemoWiFi',
        'mac-address=AA:BB:CC:DD:EE:FF',
        'cloned-mac-address=11:22:33:44:55:66',
        'seen-bssids=00:11:22:33:44:55;',
        '[wifi-security]',
        'psk=supersecret'
      ].join('\n') + '\n',
      'utf8'
    )
    writeFileSync(otherPath, '[connection]\nid=OldHome\ntype=wifi\n', 'utf8')
    chmodSync(demoPath, 0o644)

    const res = spawnSync('bash', [SEAL_SCRIPT, '--yes', '--keep-wifi', 'DemoWiFi'], {
      env: {
        ...process.env,
        KIOSK_SEAL_WIFI_ONLY: '1',
        NM_CONNECTIONS_DIR: nmDir
      },
      encoding: 'utf8'
    })
    expect(res.status, res.stderr).toBe(0)
    expect(existsSync(demoPath)).toBe(true)
    expect(existsSync(otherPath)).toBe(false)

    const cleaned = readFileSync(demoPath, 'utf8')
    expect(cleaned).toContain('id=DemoWiFi')
    expect(cleaned).toContain('psk=supersecret')
    expect(cleaned).not.toContain('mac-address=')
    expect(cleaned).not.toContain('cloned-mac-address=')
    expect(cleaned).not.toContain('seen-bssids=')
    expect(statSync(demoPath).mode & 0o777).toBe(0o600)
  })
})
