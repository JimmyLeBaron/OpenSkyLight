import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveAppVersion } from '../../src/main/services/bootHealth'

const SCRIPT_PATH = resolve('scripts/kiosk-autoupdate.sh')

interface MockRelease {
  tag_name: string
  draft?: boolean
  prerelease?: boolean
  tarGz: Buffer
  sha256Text: string
}

function buildReleaseArchive(root: string, version: string, healthy: boolean): { tarGz: Buffer; sha256Text: string } {
  const srcDir = join(root, `pkg-${version}-${Math.random().toString(36).slice(2, 6)}`)
  mkdirSync(srcDir, { recursive: true })
  const binPath = join(srcDir, 'openskylight')
  writeFileSync(
    binPath,
    `#!/usr/bin/env bash\necho "${version}"\n`,
    'utf8'
  )
  chmodSync(binPath, 0o755)
  writeFileSync(join(srcDir, 'HEALTHY'), healthy ? '1' : '0', 'utf8')

  const tarPath = join(root, `openskylight-linux-x64-${version}-${Math.random().toString(36).slice(2, 6)}.tar.gz`)
  execFileSync('tar', ['-C', srcDir, '-czf', tarPath, '.'])
  const tarGz = readFileSync(tarPath)
  const digest = createHash('sha256').update(tarGz).digest('hex')
  return { tarGz, sha256Text: `${digest}  openskylight-linux-x64.tar.gz\n` }
}

function makeFakeSystemctl(
  dir: string,
  currentLink: string,
  markerPath: string
): { cmd: string; stateFile: string; argsLog: string } {
  mkdirSync(dir, { recursive: true })
  const stateFile = join(dir, 'svc-active')
  const argsLog = join(dir, 'systemctl-args.log')
  const cmd = join(dir, 'fake-systemctl')
  const script = `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >>"${argsLog}"
if [[ "\${1:-}" == "--user" ]]; then
  shift
  if [[ "\${1:-}" == "-M" ]]; then
    shift 2
  fi
fi
action="\${1:-}"
if [[ "$action" == "restart" ]]; then
  if [[ -L "${currentLink}" && -f "${currentLink}/HEALTHY" && "$(cat "${currentLink}/HEALTHY")" == "1" ]]; then
    ver="$(basename "$(readlink -f "${currentLink}")")"
    now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    mkdir -p "$(dirname "${markerPath}")"
    printf '{"version":"%s","pid":1234,"bootedAt":"%s"}\\n' "$ver" "$now" >"${markerPath}"
    echo "1" >"${stateFile}"
    exit 0
  fi
  echo "0" >"${stateFile}"
  exit 0
fi
if [[ "$action" == "is-active" ]]; then
  if [[ -f "${stateFile}" && "$(cat "${stateFile}")" == "1" ]]; then
    exit 0
  fi
  exit 3
fi
exit 0
`
  writeFileSync(cmd, script, 'utf8')
  chmodSync(cmd, 0o755)
  return { cmd, stateFile, argsLog }
}

async function startMockServer(getReleases: () => MockRelease[]): Promise<{ server: Server; baseUrl: string }> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const releases = getReleases()

    const toJson = (rel: MockRelease) => ({
      tag_name: rel.tag_name,
      draft: Boolean(rel.draft),
      prerelease: Boolean(rel.prerelease),
      assets: [
        {
          name: 'openskylight-linux-x64.tar.gz',
          browser_download_url: `${base}/dl/${rel.tag_name}/openskylight-linux-x64.tar.gz`
        },
        {
          name: 'openskylight-linux-x64.tar.gz.sha256',
          browser_download_url: `${base}/dl/${rel.tag_name}/openskylight-linux-x64.tar.gz.sha256`
        }
      ]
    })

    if (url.pathname === '/repos/example/OpenSkyLight/releases/latest') {
      const stable = releases.find((r) => !r.draft && !r.prerelease)
      if (!stable) {
        res.writeHead(404).end('not found')
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(toJson(stable)))
      return
    }

    if (url.pathname === '/repos/example/OpenSkyLight/releases') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(releases.map(toJson)))
      return
    }

    const dlMatch = /^\/dl\/([^/]+)\/(.+)$/.exec(url.pathname)
    if (dlMatch) {
      const rel = releases.find((r) => r.tag_name === dlMatch[1])
      if (!rel) {
        res.writeHead(404).end('missing release')
        return
      }
      if (dlMatch[2] === 'openskylight-linux-x64.tar.gz') {
        res.writeHead(200, { 'Content-Type': 'application/gzip' }).end(rel.tarGz)
        return
      }
      if (dlMatch[2] === 'openskylight-linux-x64.tar.gz.sha256') {
        res.writeHead(200, { 'Content-Type': 'text/plain' }).end(rel.sha256Text)
        return
      }
    }

    res.writeHead(404).end('not found')
  })

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const port = (server.address() as AddressInfo).port
  return { server, baseUrl: `http://127.0.0.1:${port}` }
}

describe.skipIf(process.platform === 'win32')('kiosk-autoupdate.sh', () => {
  const temps: string[] = []
  const servers: Server[] = []

  const mkTmp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'osl-updater-test-'))
    temps.push(dir)
    return dir
  }

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop()!
      await new Promise<void>((res) => s.close(() => res()))
    }
    while (temps.length > 0) {
      rmSync(temps.pop()!, { recursive: true, force: true })
    }
  })

  function runUpdater(env: Record<string, string>): Promise<{ status: number | null; stdout: string; stderr: string }> {
    return new Promise((resolveRun, rejectRun) => {
      const child = spawn('bash', [SCRIPT_PATH], {
        env: { ...process.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe']
      })
      let stdout = ''
      let stderr = ''
      child.stdout.on('data', (chunk) => {
        stdout += String(chunk)
      })
      child.stderr.on('data', (chunk) => {
        stderr += String(chunk)
      })
      child.on('error', rejectRun)
      child.on('close', (status) => resolveRun({ status, stdout, stderr }))
    })
  }

  function makeEnv(
    root: string,
    baseUrl: string,
    channel: 'stable' | 'beta' = 'stable',
    serviceScope: 'user' | 'system' = 'user'
  ) {
    const installRoot = join(root, 'opt', 'openskylight')
    const currentLink = `${installRoot}-current`
    const prevLink = `${installRoot}-prev`
    const releasesDir = `${installRoot}-releases`
    const stateDir = join(root, 'state')
    const markerPath = join(root, 'userData', 'last-healthy-boot.json')
    const fakeSys = makeFakeSystemctl(root, currentLink, markerPath)
    return {
      installRoot,
      currentLink,
      prevLink,
      releasesDir,
      stateDir,
      markerPath,
      argsLog: fakeSys.argsLog,
      env: {
        OPENSKYLIGHT_UPDATER_ENV: join(root, 'nonexistent.env'),
        GITHUB_REPO: 'example/OpenSkyLight',
        CHANNEL: channel,
        GITHUB_API_BASE: baseUrl,
        INSTALL_ROOT: installRoot,
        RELEASES_DIR: releasesDir,
        CURRENT_LINK: currentLink,
        PREV_LINK: prevLink,
        STATE_DIR: stateDir,
        KIOSK_USER: 'testuser',
        SERVICE_SCOPE: serviceScope,
        BOOT_MARKER_PATH: markerPath,
        LOCK_FILE: join(stateDir, 'updater.lock'),
        HEALTH_WAIT_SECONDS: '3',
        STABILITY_SECONDS: '0',
        SYSTEMCTL_CMD: fakeSys.cmd,
        SKIP_CHOWN: '1'
      }
    }
  }

  it('installs fresh release, upgrades cleanly, and prunes releases beyond current and prev', async () => {
    const root = mkTmp()
    const v1 = buildReleaseArchive(root, '1.0.0', true)
    const v2 = buildReleaseArchive(root, '1.1.0', true)
    const v3 = buildReleaseArchive(root, '1.2.0', true)
    let activeReleases: MockRelease[] = [{ tag_name: 'v1.0.0', ...v1 }]

    const { server, baseUrl } = await startMockServer(() => activeReleases)
    servers.push(server)
    const ctx = makeEnv(root, baseUrl)

    expect((await runUpdater(ctx.env)).status).toBe(0)
    expect(basename(readlinkSync(ctx.currentLink))).toBe('1.0.0')

    activeReleases = [{ tag_name: 'v1.1.0', ...v2 }]
    expect((await runUpdater(ctx.env)).status).toBe(0)
    expect(basename(readlinkSync(ctx.currentLink))).toBe('1.1.0')
    expect(basename(readlinkSync(ctx.prevLink))).toBe('1.0.0')

    activeReleases = [{ tag_name: 'v1.2.0', ...v3 }]
    expect((await runUpdater(ctx.env)).status).toBe(0)
    expect(basename(readlinkSync(ctx.currentLink))).toBe('1.2.0')
    expect(basename(readlinkSync(ctx.prevLink))).toBe('1.1.0')
    expect(existsSync(join(ctx.releasesDir, '1.0.0'))).toBe(false)
    expect(existsSync(join(ctx.releasesDir, '1.1.0'))).toBe(true)
    expect(existsSync(join(ctx.releasesDir, '1.2.0'))).toBe(true)
  })

  it('aborts cleanly on SHA-256 mismatch without touching the active symlink', async () => {
    const root = mkTmp()
    const v1 = buildReleaseArchive(root, '1.0.0', true)
    const v2 = buildReleaseArchive(root, '1.1.0', true)
    let activeReleases: MockRelease[] = [{ tag_name: 'v1.0.0', ...v1 }]

    const { server, baseUrl } = await startMockServer(() => activeReleases)
    servers.push(server)
    const ctx = makeEnv(root, baseUrl)

    expect((await runUpdater(ctx.env)).status).toBe(0)
    expect(basename(readlinkSync(ctx.currentLink))).toBe('1.0.0')

    activeReleases = [{ tag_name: 'v1.1.0', tarGz: v2.tarGz, sha256Text: `${'0'.repeat(64)}  openskylight-linux-x64.tar.gz\n` }]
    const bad = await runUpdater(ctx.env)
    expect(bad.status).not.toBe(0)
    expect(basename(readlinkSync(ctx.currentLink))).toBe('1.0.0')
    expect(existsSync(join(ctx.releasesDir, '1.1.0'))).toBe(false)
  })

  it('rolls back an unhealthy release, records failed-versions, deletes broken dir, and skips on retry', async () => {
    const root = mkTmp()
    const v1 = buildReleaseArchive(root, '1.0.0', true)
    const badV2 = buildReleaseArchive(root, '1.1.0', false)
    let activeReleases: MockRelease[] = [{ tag_name: 'v1.0.0', ...v1 }]

    const { server, baseUrl } = await startMockServer(() => activeReleases)
    servers.push(server)
    const ctx = makeEnv(root, baseUrl)

    expect((await runUpdater(ctx.env)).status).toBe(0)
    expect(basename(readlinkSync(ctx.currentLink))).toBe('1.0.0')

    activeReleases = [{ tag_name: 'v1.1.0', ...badV2 }]
    const failRun = await runUpdater(ctx.env)
    expect(failRun.status).not.toBe(0)
    expect(basename(readlinkSync(ctx.currentLink))).toBe('1.0.0')
    expect(existsSync(join(ctx.releasesDir, '1.1.0'))).toBe(false)
    expect(readFileSync(join(ctx.stateDir, 'failed-versions'), 'utf8')).toContain('1.1.0')

    const retryRun = await runUpdater(ctx.env)
    expect(retryRun.status).toBe(0)
    expect(retryRun.stdout).toMatch(/previously failed/i)
    expect(basename(readlinkSync(ctx.currentLink))).toBe('1.0.0')
  })

  it('filters prereleases by channel (stable ignores beta, beta installs beta)', async () => {
    const root = mkTmp()
    const stableV1 = buildReleaseArchive(root, '1.0.0', true)
    const betaV2 = buildReleaseArchive(root, '1.1.0-beta.1', true)
    const releases: MockRelease[] = [
      { tag_name: 'v1.1.0-beta.1', prerelease: true, ...betaV2 },
      { tag_name: 'v1.0.0', prerelease: false, ...stableV1 }
    ]

    const { server, baseUrl } = await startMockServer(() => releases)
    servers.push(server)

    const stableCtx = makeEnv(join(root, 'stable'), baseUrl, 'stable')
    mkdirSync(join(root, 'stable'), { recursive: true })
    expect((await runUpdater(stableCtx.env)).status).toBe(0)
    expect(basename(readlinkSync(stableCtx.currentLink))).toBe('1.0.0')

    const betaCtx = makeEnv(join(root, 'beta'), baseUrl, 'beta', 'system')
    mkdirSync(join(root, 'beta'), { recursive: true })
    expect((await runUpdater(betaCtx.env)).status).toBe(0)
    expect(basename(readlinkSync(betaCtx.currentLink))).toBe('1.1.0-beta.1')
    expect(readFileSync(stableCtx.argsLog, 'utf8')).toContain('--user -M testuser@ restart openskylight.service')
    expect(readFileSync(betaCtx.argsLog, 'utf8')).not.toContain('--user')
  })

  it('STAGE_ONLY=1 installs and symlinks release without restarting service or writing failed-versions', async () => {
    const root = mkTmp()
    const badV1 = buildReleaseArchive(root, '1.0.0', false)
    const activeReleases: MockRelease[] = [{ tag_name: 'v1.0.0', ...badV1 }]

    const { server, baseUrl } = await startMockServer(() => activeReleases)
    servers.push(server)
    const ctx = makeEnv(root, baseUrl)

    const res = await runUpdater({ ...ctx.env, STAGE_ONLY: '1' })
    expect(res.status, res.stderr).toBe(0)
    expect(res.stdout).toMatch(/STAGE_ONLY=1/)
    expect(basename(readlinkSync(ctx.currentLink))).toBe('1.0.0')
    expect(readFileSync(join(ctx.stateDir, 'current-version'), 'utf8').trim()).toBe('1.0.0')
    expect(existsSync(ctx.argsLog)).toBe(false)
    expect(existsSync(join(ctx.stateDir, 'failed-versions'))).toBe(false)
  })
})

describe('bootHealth', () => {
  const temps: string[] = []
  const mkTmp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'osl-boothealth-test-'))
    temps.push(dir)
    return dir
  }

  afterEach(() => {
    while (temps.length > 0) {
      rmSync(temps.pop()!, { recursive: true, force: true })
    }
  })

  it('resolveAppVersion reads package.json (walking up from out/main) when unpackaged and uses fallback when packaged', () => {
    const root = mkTmp()
    const nested = join(root, 'out', 'main')
    mkdirSync(nested, { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'openskylight', version: '0.8.0' }), 'utf8')
    expect(resolveAppVersion(root, '34.5.8', false)).toBe('0.8.0')
    expect(resolveAppVersion(nested, '34.5.8', false)).toBe('0.8.0')
    expect(resolveAppVersion(nested, '0.9.1', true)).toBe('0.9.1')
    expect(resolveAppVersion(mkTmp(), '34.5.8', false)).toBe('34.5.8')
  })
})
