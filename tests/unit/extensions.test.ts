import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  collectExtensionNavTabs,
  extensionTileType,
  extensionViewId,
  isExtensionTileType,
  isExtensionView
} from '../../src/shared/extensions'
import { COMPANION_CHANNELS } from '../../src/shared/ipc/companionChannels'
import { sanitizeLayout } from '../../src/shared/home'
import { extractZipSafely } from '../../src/main/services/zipExtract'
import { createExtensionManager, parseGitHubRepo } from '../../src/main/services/extensionManager'
import type { SettingsService } from '../../src/main/services/settingsService'
import type { PeopleService } from '../../src/main/services/peopleService'

/** Minimal pure-JS ZIP writer for unit tests (supports stored & deflated entries). */
function buildTestZip(entries: { name: string; content: string | Buffer; deflate?: boolean }[]): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const e of entries) {
    const raw = typeof e.content === 'string' ? Buffer.from(e.content, 'utf8') : e.content
    const method = e.deflate ? 8 : 0
    const comp = e.deflate ? deflateRawSync(raw) : raw
    const nameBuf = Buffer.from(e.name, 'utf8')

    const lfh = Buffer.alloc(30)
    lfh.writeUInt32LE(0x04034b50, 0)
    lfh.writeUInt16LE(20, 4)
    lfh.writeUInt16LE(method, 8)
    lfh.writeUInt32LE(comp.length, 18)
    lfh.writeUInt32LE(raw.length, 22)
    lfh.writeUInt16LE(nameBuf.length, 26)
    localParts.push(lfh, nameBuf, comp)

    const cdh = Buffer.alloc(46)
    cdh.writeUInt32LE(0x02014b50, 0)
    cdh.writeUInt16LE(20, 4)
    cdh.writeUInt16LE(20, 6)
    cdh.writeUInt16LE(method, 10)
    cdh.writeUInt32LE(comp.length, 20)
    cdh.writeUInt32LE(raw.length, 24)
    cdh.writeUInt16LE(nameBuf.length, 28)
    cdh.writeUInt32LE(offset, 42)
    centralParts.push(cdh, nameBuf)

    offset += lfh.length + nameBuf.length + comp.length
  }

  const cdBuf = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)

  return Buffer.concat([...localParts, cdBuf, eocd])
}

function makeMemorySettings(
  initialLayout: ReturnType<SettingsService['getAll']>['homeLayout'] = [],
  initialExtNavTabs: Record<string, boolean> = {}
): SettingsService {
  const store = new Map<string, string>()
  let homeLayout = initialLayout
  let homePages: ReturnType<SettingsService['getAll']>['homePages'] = undefined
  let extensionNavTabs = initialExtNavTabs
  return {
    getAll: () =>
      ({ weekStartsOn: 0, timeFormat: '12h', homeLayout, homePages, extensionNavTabs } as ReturnType<
        SettingsService['getAll']
      >),
    set: (patch) => {
      if (patch.homeLayout) homeLayout = patch.homeLayout
      if (patch.homePages) homePages = patch.homePages
      if (patch.extensionNavTabs) extensionNavTabs = patch.extensionNavTabs
      return {
        weekStartsOn: 0,
        timeFormat: '12h',
        homeLayout,
        homePages,
        extensionNavTabs
      } as ReturnType<SettingsService['getAll']>
    },
    getRaw: (k: string) => store.get(k) ?? null,
    setRaw: (k: string, v: string) => void store.set(k, v),
    deleteRaw: (k: string) => void store.delete(k)
  }
}

function makeStubPeople(): PeopleService {
  return {
    list: () => [{ id: 'p1', name: 'Alex', color: '#0091FF', role: 'adult', sortOrder: 0 }]
  } as unknown as PeopleService
}

describe('extensions framework', () => {
  const temps: string[] = []
  const mkTmp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'osl-ext-test-'))
    temps.push(dir)
    return dir
  }

  afterEach(() => {
    while (temps.length > 0) {
      rmSync(temps.pop()!, { recursive: true, force: true })
    }
  })

  it('recognizes extension tile types, view ids, and preserves ext:* tiles in sanitizeLayout', () => {
    const tileType = extensionTileType('sample-ext', 'hello-tile')
    const viewId = extensionViewId('sample-ext', 'main-page')
    expect(isExtensionTileType(tileType)).toBe(true)
    expect(isExtensionView(viewId)).toBe(true)
    expect(isExtensionTileType('ext:BAD_ID:tile')).toBe(false)

    const sanitized = sanitizeLayout([
      { id: 't1', type: tileType, x: 0, y: 0, w: 4, h: 2, config: { color: '#46A758' } }
    ])
    expect(sanitized).toHaveLength(1)
    expect(sanitized[0].type).toBe(tileType)
    expect(sanitized[0].config?.color).toBe('#46A758')
  })

  it('extracts ZIP archives safely, strips wrapper folders, and blocks Zip-Slip traversal', () => {
    const dest = mkTmp()
    const zip = buildTestZip([
      { name: 'my-ext-v1/manifest.json', content: '{"id":"demo"}', deflate: true },
      { name: 'my-ext-v1/dist/main.js', content: 'module.exports = {}' }
    ])
    extractZipSafely(zip, dest)
    expect(readFileSync(join(dest, 'manifest.json'), 'utf8')).toBe('{"id":"demo"}')
    expect(readFileSync(join(dest, 'dist/main.js'), 'utf8')).toBe('module.exports = {}')

    const evil = buildTestZip([{ name: '../escaped.txt', content: 'nope' }])
    expect(() => extractZipSafely(evil, mkTmp())).toThrow(/traversal/i)
  })

  it('parses GitHub repository slugs and URLs', () => {
    expect(parseGitHubRepo('octocat/my-ext').slug).toBe('octocat/my-ext')
    expect(parseGitHubRepo('https://github.com/octocat/my-ext.git').slug).toBe('octocat/my-ext')
    expect(() => parseGitHubRepo('not a repo!')).toThrow()
  })

  it('installs from GitHub release zip, runs main.js with scoped storage & companion gating, and checks updates', async () => {
    const root = mkTmp()
    const extensionsDir = join(root, 'extensions')
    const dataRootDir = join(root, 'extensions-data')
    const settings = makeMemorySettings()
    const people = makeStubPeople()
    const broadcast = vi.fn()

    const manifest = {
      id: 'hello-ext',
      name: 'Hello Extension',
      version: '1.0.0',
      description: 'Test extension',
      entry: { main: 'main.js', renderer: 'renderer.js', companion: 'companion.js' },
      tiles: [{ id: 'card', label: 'Hello Card', description: 'Says hi', minW: 2, minH: 2, defaultW: 3, defaultH: 2 }],
      pages: [],
      companionPages: [{ id: 'home', label: 'Hello' }]
    }
    const mainJs = `
      module.exports.activate = (ctx) => {
        ctx.secrets.set('apiKey', 'secret-123');
        ctx.ipc.handle('ping', (p) => ({
          pong: p,
          peopleCount: ctx.people.list().length,
          secret: ctx.secrets.get('apiKey'),
          setting: ctx.settings.get('greeting', 'hi'),
          dataDir: ctx.dataDir
        }), { companion: true });
        ctx.ipc.handle('kioskOnly', () => ({ ok: true }));
        ctx.ipc.handle('notify', () => {
          ctx.broadcast();
          return { notified: true };
        });
      };
    `
    const zipBuf = buildTestZip([
      { name: 'hello-ext/manifest.json', content: JSON.stringify(manifest), deflate: true },
      { name: 'hello-ext/main.js', content: mainJs, deflate: true },
      { name: 'hello-ext/renderer.js', content: '// renderer' },
      { name: 'hello-ext/companion.js', content: '// companion' }
    ])

    let latestTag = 'v1.0.0'
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith('/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: latestTag,
            assets: [{ name: 'hello-ext.zip', browser_download_url: 'https://downloads.example.com/hello-ext.zip' }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url === 'https://downloads.example.com/hello-ext.zip') {
        return new Response(new Uint8Array(zipBuf), { status: 200 })
      }
      return new Response('Not found', { status: 404 })
    }) as unknown as typeof fetch

    const mgr = createExtensionManager({
      extensionsDir,
      dataRootDir,
      settings,
      people,
      broadcast,
      fetchFn,
      registerProtocol: false
    })
    await mgr.start()

    const installed = await mgr.installFromGitHub('example-org/hello-ext')
    expect(installed.id).toBe('hello-ext')
    expect(installed.enabled).toBe(true)
    expect(installed.hasRendererBundle).toBe(true)
    expect(installed.hasCompanionBundle).toBe(true)
    expect(installed.loadError).toBeNull()

    // Settings persistence
    mgr.setSettings('hello-ext', { greeting: 'howdy' })
    expect(mgr.getSettings('hello-ext')).toEqual({ greeting: 'howdy' })

    // Kiosk can call both handlers; companion can only call companion:true handler
    const pingRes = (await mgr.invoke('hello-ext', 'ping', { n: 42 }, 'companion')) as Record<string, unknown>
    expect(pingRes.pong).toEqual({ n: 42 })
    expect(pingRes.peopleCount).toBe(1)
    expect(pingRes.secret).toBe('secret-123')
    expect(pingRes.setting).toBe('howdy')
    expect(existsSync(String(pingRes.dataDir))).toBe(true)

    expect(await mgr.invoke('hello-ext', 'kioskOnly', undefined, 'kiosk')).toEqual({ ok: true })
    await expect(mgr.invoke('hello-ext', 'kioskOnly', undefined, 'companion')).rejects.toThrow(/companion/i)

    // ctx.broadcast emits push:dataChanged scoped to ext:<id>
    broadcast.mockClear()
    expect(await mgr.invoke('hello-ext', 'notify', undefined, 'kiosk')).toEqual({ notified: true })
    expect(broadcast).toHaveBeenCalledWith('push:dataChanged', { domain: 'ext:hello-ext' })

    // Safe asset serving blocks traversal
    expect(mgr.readAsset('hello-ext', 'renderer.js')?.content.toString('utf8')).toBe('// renderer')
    expect(mgr.readAsset('hello-ext', '../secret')).toBeNull()

    // Update check detects newer tag
    latestTag = 'v1.2.0'
    const updates = await mgr.checkUpdates()
    expect(updates).toHaveLength(1)
    expect(updates[0].hasUpdate).toBe(true)
    expect(updates[0].latestVersion).toBe('1.2.0')

    // Disable unloads runtime
    await mgr.setEnabled('hello-ext', false)
    await expect(mgr.invoke('hello-ext', 'ping', undefined, 'kiosk')).rejects.toThrow(/not loaded/i)

    // Uninstall preserves dataDir when purgeData=false and removes only this extension's home tiles and nav tab settings
    settings.set({
      homeLayout: [
        { id: 't-builtin', type: 'todayEvents', x: 0, y: 0, w: 4, h: 6 },
        { id: 't-hello', type: 'ext:hello-ext:card', x: 4, y: 0, w: 3, h: 2 },
        { id: 't-other', type: 'ext:other-ext:widget', x: 7, y: 0, w: 3, h: 2 }
      ],
      homePages: [
        {
          id: 'p1',
          name: 'Home',
          tiles: [
            { id: 't-builtin', type: 'todayEvents', x: 0, y: 0, w: 4, h: 6 },
            { id: 't-hello', type: 'ext:hello-ext:card', x: 4, y: 0, w: 3, h: 2 }
          ]
        },
        {
          id: 'p2',
          name: 'Other',
          tiles: [
            { id: 't-hello-2', type: 'ext:hello-ext:card', x: 0, y: 0, w: 3, h: 2 },
            { id: 't-other', type: 'ext:other-ext:widget', x: 3, y: 0, w: 3, h: 2 }
          ]
        }
      ],
      extensionNavTabs: {
        'ext:hello-ext:home': false,
        'ext:other-ext:main': false
      }
    })
    const dataFile = join(String(pingRes.dataDir), 'keep.txt')
    writeFileSync(dataFile, 'kept')
    await mgr.uninstall('hello-ext', false)
    expect(mgr.list()).toHaveLength(0)
    expect(existsSync(dataFile)).toBe(true)
    expect(settings.getAll().homeLayout.map((t) => t.id)).toEqual(['t-builtin', 't-other'])
    expect(settings.getAll().homePages?.map((p) => p.tiles.map((t) => t.id))).toEqual([['t-builtin'], ['t-other']])
    expect(settings.getAll().extensionNavTabs).toEqual({ 'ext:other-ext:main': false })
    expect(broadcast).toHaveBeenCalledWith('push:dataChanged', { domain: 'settings' })
  })

  it('exposes safe extension management channels to the Phone Companion and blocks installLocal', () => {
    const allowed = [
      'extensions:list',
      'extensions:invoke',
      'extensions:installGitHub',
      'extensions:setEnabled',
      'extensions:uninstall',
      'extensions:checkUpdates',
      'extensions:getSettings',
      'extensions:setSettings'
    ] as const
    for (const ch of allowed) {
      expect(COMPANION_CHANNELS.has(ch)).toBe(true)
    }
    expect(COMPANION_CHANNELS.has('extensions:installLocal')).toBe(false)
  })

  it('collectExtensionNavTabs includes enabled kiosk showInNav and companion pages and deduplicates shared IDs', () => {
    const items = collectExtensionNavTabs([
      {
        id: 'demo-ext',
        enabled: true,
        installedAt: null,
        sourceRepo: null,
        loadError: null,
        hasRendererBundle: true,
        hasCompanionBundle: true,
        hasStyleBundle: false,
        manifest: {
          id: 'demo-ext',
          name: 'Demo Ext',
          version: '1.0.0',
          description: 'Demo',
          hasSettings: false,
          entry: {},
          tiles: [],
          pages: [
            { id: 'shared', label: 'Shared', showInNav: true },
            { id: 'hidden-reader', label: 'Reader', showInNav: false },
            { id: 'kiosk-only', label: 'Kiosk Tab', showInNav: true }
          ],
          companionPages: [
            { id: 'shared', label: 'Shared', showInNav: true },
            { id: 'hidden-phone', label: 'Hidden Phone', showInNav: false },
            { id: 'phone-only', label: 'Phone Tab', showInNav: true }
          ]
        }
      },
      {
        id: 'disabled-ext',
        enabled: false,
        installedAt: null,
        sourceRepo: null,
        loadError: null,
        hasRendererBundle: true,
        hasCompanionBundle: true,
        hasStyleBundle: false,
        manifest: {
          id: 'disabled-ext',
          name: 'Disabled Ext',
          version: '1.0.0',
          description: 'Disabled',
          hasSettings: false,
          entry: {},
          tiles: [],
          pages: [{ id: 'tab', label: 'Hidden', showInNav: true }],
          companionPages: [{ id: 'tab', label: 'Hidden', showInNav: true }]
        }
      },
      {
        id: 'no-companion-bundle',
        enabled: true,
        installedAt: null,
        sourceRepo: null,
        loadError: null,
        hasRendererBundle: false,
        hasCompanionBundle: false,
        hasStyleBundle: false,
        manifest: {
          id: 'no-companion-bundle',
          name: 'No Bundle',
          version: '1.0.0',
          description: 'No bundle',
          hasSettings: false,
          entry: {},
          tiles: [],
          pages: [],
          companionPages: [{ id: 'ghost', label: 'Ghost', showInNav: true }]
        }
      }
    ])

    expect(items).toEqual([
      {
        id: 'ext:demo-ext:shared',
        extensionId: 'demo-ext',
        extensionName: 'Demo Ext',
        label: 'Shared',
        kiosk: true,
        companion: true
      },
      {
        id: 'ext:demo-ext:kiosk-only',
        extensionId: 'demo-ext',
        extensionName: 'Demo Ext',
        label: 'Kiosk Tab',
        kiosk: true,
        companion: false
      },
      {
        id: 'ext:demo-ext:phone-only',
        extensionId: 'demo-ext',
        extensionName: 'Demo Ext',
        label: 'Phone Tab',
        kiosk: false,
        companion: true
      }
    ])
  })

  it('rolls back an update when the new extension throws during activate()', async () => {
    const root = mkTmp()
    const extensionsDir = join(root, 'extensions')
    const dataRootDir = join(root, 'extensions-data')
    const settings = makeMemorySettings()
    const people = makeStubPeople()
    const broadcast = vi.fn()

    const makeZip = (version: string, mainJs: string): Buffer =>
      buildTestZip([
        {
          name: 'rb-ext/manifest.json',
          content: JSON.stringify({
            id: 'rb-ext',
            name: 'Rollback Ext',
            version,
            description: 'Rollback test',
            entry: { main: 'main.js' },
            tiles: [],
            pages: [],
            companionPages: []
          }),
          deflate: true
        },
        { name: 'rb-ext/main.js', content: mainJs, deflate: true }
      ])

    const v1Zip = makeZip('1.0.0', `module.exports.activate = (ctx) => { ctx.ipc.handle('ver', () => '1.0.0'); };`)
    const badZip = makeZip('1.1.0', `module.exports.activate = () => { throw new Error('boom on 1.1.0'); };`)
    let currentTag = 'v1.0.0'
    let currentZip = v1Zip

    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith('/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: currentTag,
            assets: [{ name: 'rb-ext.zip', browser_download_url: 'https://downloads.example.com/rb-ext.zip' }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url === 'https://downloads.example.com/rb-ext.zip') {
        return new Response(new Uint8Array(currentZip), { status: 200 })
      }
      return new Response('Not found', { status: 404 })
    }) as unknown as typeof fetch

    const mgr = createExtensionManager({
      extensionsDir,
      dataRootDir,
      settings,
      people,
      broadcast,
      fetchFn,
      registerProtocol: false,
      enableAutoUpdate: false
    })
    await mgr.start()

    await mgr.installFromGitHub('example-org/rb-ext')
    expect(await mgr.invoke('rb-ext', 'ver', undefined, 'kiosk')).toBe('1.0.0')

    currentTag = 'v1.1.0'
    currentZip = badZip
    await expect(mgr.installFromGitHub('example-org/rb-ext')).rejects.toThrow(/rolled back/i)

    // Previous version remains installed and runnable
    const list = mgr.list()
    expect(list).toHaveLength(1)
    expect(list[0].manifest.version).toBe('1.0.0')
    expect(list[0].loadError).toBeNull()
    expect(await mgr.invoke('rb-ext', 'ver', undefined, 'kiosk')).toBe('1.0.0')
  })

  it('autoUpdateAll upgrades healthy releases and skips broken versions on repeat runs', async () => {
    const root = mkTmp()
    const extensionsDir = join(root, 'extensions')
    const dataRootDir = join(root, 'extensions-data')
    const settings = makeMemorySettings()
    const people = makeStubPeople()
    const broadcast = vi.fn()

    const makeZip = (version: string, mainJs: string): Buffer =>
      buildTestZip([
        {
          name: 'au-ext/manifest.json',
          content: JSON.stringify({
            id: 'au-ext',
            name: 'Auto Ext',
            version,
            description: 'Auto update test',
            entry: { main: 'main.js' },
            tiles: [],
            pages: [],
            companionPages: []
          }),
          deflate: true
        },
        { name: 'au-ext/main.js', content: mainJs, deflate: true }
      ])

    let currentTag = 'v1.0.0'
    let currentZip = makeZip('1.0.0', `module.exports.activate = (ctx) => { ctx.ipc.handle('ver', () => '1.0.0'); };`)
    let downloadCount = 0

    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith('/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: currentTag,
            assets: [{ name: 'au-ext.zip', browser_download_url: 'https://downloads.example.com/au-ext.zip' }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url === 'https://downloads.example.com/au-ext.zip') {
        downloadCount++
        return new Response(new Uint8Array(currentZip), { status: 200 })
      }
      return new Response('Not found', { status: 404 })
    }) as unknown as typeof fetch

    const mgr = createExtensionManager({
      extensionsDir,
      dataRootDir,
      settings,
      people,
      broadcast,
      fetchFn,
      registerProtocol: false,
      enableAutoUpdate: false
    })
    await mgr.start()
    await mgr.installFromGitHub('example-org/au-ext')

    // Upgrade cleanly to 1.2.0
    currentTag = 'v1.2.0'
    currentZip = makeZip('1.2.0', `module.exports.activate = (ctx) => { ctx.ipc.handle('ver', () => '1.2.0'); };`)
    const res1 = await mgr.autoUpdateAll()
    expect(res1.updated).toEqual(['au-ext'])
    expect(res1.failed).toHaveLength(0)
    expect(await mgr.invoke('au-ext', 'ver', undefined, 'kiosk')).toBe('1.2.0')

    // Broken 1.3.0 rolls back and is skipped on repeat run
    currentTag = 'v1.3.0'
    currentZip = makeZip('1.3.0', `module.exports.activate = () => { throw new Error('broken 1.3.0'); };`)
    const beforeFailDownloads = downloadCount
    const res2 = await mgr.autoUpdateAll()
    expect(res2.updated).toHaveLength(0)
    expect(res2.failed).toHaveLength(1)
    expect(res2.failed[0].version).toBe('1.3.0')
    expect(downloadCount).toBe(beforeFailDownloads + 1)
    expect(await mgr.invoke('au-ext', 'ver', undefined, 'kiosk')).toBe('1.2.0')

    const res3 = await mgr.autoUpdateAll()
    expect(res3.updated).toHaveLength(0)
    expect(res3.failed).toHaveLength(0)
    expect(downloadCount).toBe(beforeFailDownloads + 1)
  })

  it('exposes caller, kiosk power helpers, and auth guard to extension main handlers', async () => {
    const root = mkTmp()
    const extensionsDir = join(root, 'extensions')
    const dataRootDir = join(root, 'extensions-data')
    const settings = makeMemorySettings()
    const people = makeStubPeople()
    const broadcast = vi.fn()
    const extDir = join(extensionsDir, 'hook-ext')
    mkdirSync(extDir, { recursive: true })
    writeFileSync(
      join(extDir, 'manifest.json'),
      JSON.stringify({
        id: 'hook-ext',
        name: 'Hook Test',
        version: '1.0.0',
        description: 'Tests host hooks',
        entry: { main: 'main.js' },
        tiles: [],
        pages: [],
        companionPages: []
      })
    )
    writeFileSync(
      join(extDir, 'main.js'),
      `
      module.exports.activate = (ctx) => {
        ctx.ipc.handle('who', (_p, caller) => caller, { companion: true });
        ctx.ipc.handle('sleep', () => ctx.kiosk.isSleeping());
        ctx.ipc.handle('wake', () => { ctx.kiosk.wakeScreensaver(); return 'woke'; });
        ctx.ipc.handle('edit', (_p, caller) => {
          if (caller === 'kiosk') ctx.auth.assertUnlocked();
          return 'ok:' + caller;
        }, { companion: true });
      };
      `
    )

    let sleeping = true
    const wakeScreensaver = vi.fn()
    let unlocked = false
    const assertUnlocked = vi.fn(() => {
      if (!unlocked) throw new Error('Locked')
    })

    const mgr = createExtensionManager({
      extensionsDir,
      dataRootDir,
      settings,
      people,
      kiosk: { isSleeping: () => sleeping, wakeScreensaver },
      auth: { pinSet: () => true, isUnlocked: () => unlocked, assertUnlocked },
      broadcast,
      registerProtocol: false,
      enableAutoUpdate: false
    })
    await mgr.start()

    expect(await mgr.invoke('hook-ext', 'who', undefined, 'kiosk')).toBe('kiosk')
    expect(await mgr.invoke('hook-ext', 'who', undefined, 'companion')).toBe('companion')

    expect(await mgr.invoke('hook-ext', 'sleep', undefined, 'kiosk')).toBe(true)
    sleeping = false
    expect(await mgr.invoke('hook-ext', 'sleep', undefined, 'kiosk')).toBe(false)
    expect(await mgr.invoke('hook-ext', 'wake', undefined, 'kiosk')).toBe('woke')
    expect(wakeScreensaver).toHaveBeenCalledTimes(1)

    await expect(mgr.invoke('hook-ext', 'edit', undefined, 'kiosk')).rejects.toThrow('Locked')
    expect(await mgr.invoke('hook-ext', 'edit', undefined, 'companion')).toBe('ok:companion')

    unlocked = true
    expect(await mgr.invoke('hook-ext', 'edit', undefined, 'kiosk')).toBe('ok:kiosk')
    await mgr.shutdown()
  })
})
