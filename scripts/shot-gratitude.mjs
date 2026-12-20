// Captures 8 Gratitude Tree screenshots (kiosk light/dark, list view, drawing modal,
// composer canvas, 1280x800 Home tile + 9-tab header overflow check, companion light/dark).
// Usage: node scripts/shot-gratitude.mjs [outputDir]
import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const electronPath = require('electron')
const outDir = process.argv[2] ?? 'shots/gratitude'
mkdirSync(outDir, { recursive: true })

const remoteLeaves = [
  {
    id: 'sis-leaf-1',
    household_id: 'hh-sis',
    year: 2026,
    author_member_id: null,
    author_name: 'Hannah',
    author_color: '#D6409F',
    kind: 'text',
    text_body: 'Grateful for warm soup on a snowy evening!',
    caption: null,
    media_mime: null,
    has_media: false,
    duration_ms: null,
    created_at: '2026-12-18T18:00:00Z'
  }
]

const server = createServer((req, res) => {
  const url = req.url ?? '/'
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  if (req.method === 'POST' && url === '/api/v1/auth/join') {
    return send(201, {
      household_id: 'hh-self',
      group_id: 'g-1',
      group_name: 'Smith Family',
      display_name: "Alex's Family",
      token: 'grat-token'
    })
  }
  if (url.startsWith('/api/v1/gratitude/privacy')) return send(200, { public: true })
  if (url.startsWith('/api/v1/gratitude/households')) {
    return send(200, {
      households: [
        { household_id: 'hh-self', display_name: "Alex's Family", is_self: true, is_public: true, leaf_count: 8 },
        { household_id: 'hh-sis', display_name: "Hannah's Family", is_self: false, is_public: true, leaf_count: 1 }
      ]
    })
  }
  if (url.startsWith('/api/v1/gratitude/trees/hh-sis')) {
    return send(200, {
      household_id: 'hh-sis',
      display_name: "Hannah's Family",
      year: 2026,
      is_self: false,
      years: [2026],
      leaves: remoteLeaves
    })
  }
  if (url === '/api/v1/gratitude/leaves' && req.method === 'POST') return send(201, { ok: true })
  send(404, { detail: 'not found' })
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const hubUrl = `http://127.0.0.1:${server.address().port}`
const userData = mkdtempSync(join(tmpdir(), 'osl-grat-shot-'))
const COMPANION_PORT = 8428

const app = await electron.launch({
  executablePath: electronPath,
  args: [
    'out/main/index.js',
    '--windowed',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding'
  ],
  env: { ...process.env, OSL_USER_DATA: userData }
})

async function clickBtn(page, name) {
  await page.getByRole('button', { name, exact: true }).first().evaluate((el) => el.click())
}

async function snap(page, file) {
  const full = join(outDir, file)
  try {
    await page.screenshot({ path: full, animations: 'disabled', timeout: 8000 })
  } catch {
    const b64 = await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      return (await win.webContents.capturePage()).toPNG().toString('base64')
    })
    writeFileSync(full, Buffer.from(b64, 'base64'))
  }
}

try {
  const page = await app.firstWindow()
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('[console:error]', m.text())
  })
  page.on('pageerror', (e) => console.log('[pageerror]', e.message))

  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.webContents.setBackgroundThrottling(false)
    win.setContentSize(1600, 960)
    win.center()
  })
  await page.waitForSelector('header', { state: 'attached', timeout: 20000 })
  await page.waitForTimeout(400)

  const token = await page.evaluate(
    async ({ hubUrl, companionPort }) => {
      const inv = async (ch, p) => {
        const res = await window.osl.invoke(ch, p)
        if (!res.ok) throw new Error(`${ch}: ${res.error?.message}`)
        return res.data
      }

      // Generate a cute kid-style drawing data URL on an offscreen canvas
      const c = document.createElement('canvas')
      c.width = 640
      c.height = 380
      const ctx = c.getContext('2d')
      ctx.fillStyle = '#FFFDF8'
      ctx.fillRect(0, 0, 640, 380)
      // Grass
      ctx.fillStyle = '#46A758'
      ctx.fillRect(0, 290, 640, 90)
      // Sun
      ctx.fillStyle = '#FFB224'
      ctx.beginPath()
      ctx.arc(540, 85, 42, 0, Math.PI * 2)
      ctx.fill()
      // House
      ctx.fillStyle = '#0091FF'
      ctx.fillRect(190, 175, 190, 125)
      ctx.fillStyle = '#E5484D'
      ctx.beginPath()
      ctx.moveTo(170, 178)
      ctx.lineTo(285, 95)
      ctx.lineTo(400, 178)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#FFB224'
      ctx.fillRect(265, 225, 40, 75)
      // Happy face stick figure
      ctx.strokeStyle = '#34302A'
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.arc(105, 220, 22, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(105, 242)
      ctx.lineTo(105, 300)
      ctx.stroke()
      const drawUrl = c.toDataURL('image/png')
      const tinyAudio = 'data:audio/webm;base64,T2dnUwACAAAA'

      const alex = await inv('people:create', { name: 'Alex', color: '#0091FF', role: 'parent' })
      const sarah = await inv('people:create', { name: 'Sarah', color: '#D6409F', role: 'parent' })
      const emma = await inv('people:create', { name: 'Emma', color: '#46A758', role: 'child' })
      const leo = await inv('people:create', { name: 'Leo', color: '#F76B15', role: 'child' })

      await inv('familyHub:join', {
        serverUrl: hubUrl,
        inviteCode: 'FAMILY-2026',
        displayName: "Alex's Family"
      })

      const year = new Date().getFullYear()
      await inv('gratitude:createLeaf', { year, authorMemberId: alex.id, authorName: alex.name, authorColor: alex.color, kind: 'text', textBody: 'Grateful for Sunday dinners together with everyone.' })
      await inv('gratitude:createLeaf', { year, authorMemberId: sarah.id, authorName: sarah.name, authorColor: sarah.color, kind: 'text', textBody: 'Thankful for sunny walks in the park!' })
      await inv('gratitude:createLeaf', { year, authorMemberId: leo.id, authorName: leo.name, authorColor: leo.color, kind: 'drawing', caption: 'Our house and sunshine!', mediaDataUrl: drawUrl })
      await inv('gratitude:createLeaf', { year, authorMemberId: emma.id, authorName: emma.name, authorColor: emma.color, kind: 'voice', caption: 'Soccer team friends', mediaDataUrl: tinyAudio, durationMs: 14000 })
      await inv('gratitude:createLeaf', { year, authorMemberId: null, authorName: 'Grandma', authorColor: '#6E56CF', kind: 'text', textBody: 'Loved visiting the grandkids this weekend.' })
      await inv('gratitude:createLeaf', { year, authorMemberId: emma.id, authorName: emma.name, authorColor: emma.color, kind: 'text', textBody: 'Thankful for bedtime stories.' })
      await inv('gratitude:createLeaf', { year, authorMemberId: leo.id, authorName: leo.name, authorColor: leo.color, kind: 'voice', caption: 'Ice cream night', mediaDataUrl: tinyAudio, durationMs: 9000 })
      await inv('gratitude:createLeaf', { year, authorMemberId: alex.id, authorName: alex.name, authorColor: alex.color, kind: 'text', textBody: 'Grateful for cozy warm blankets.' })

      await inv('settings:set', {
        patch: {
          theme: 'light',
          defaultView: 'home',
          companion: { enabled: true, port: companionPort },
          homeLayout: [
            { id: 'gt-today', type: 'todayEvents', x: 0, y: 0, w: 4, h: 6 },
            { id: 'gt-week', type: 'weekAgenda', x: 4, y: 0, w: 4, h: 6 },
            { id: 'gt-tree', type: 'gratitudeTree', x: 8, y: 0, w: 4, h: 6 }
          ]
        }
      })

      await new Promise((r) => setTimeout(r, 400))
      const issued = await inv('companion:issueToken', undefined)

      // Enable a Parent PIN after parent-gated seeding so the Phone Companion shows "Unlock Kiosk"!
      await inv('auth:setPin', { pin: '1234' })
      await inv('auth:lock', undefined)

      return issued.url.split('#t=')[1]
    },
    { hubUrl, companionPort: COMPANION_PORT }
  )

  await page.reload()
  await page.waitForSelector('header', { state: 'attached', timeout: 20000 })
  await page.waitForTimeout(700)

  // 1. Tree view (Light)
  await clickBtn(page, 'Tree')
  await page.waitForSelector('text=Our Tree', { state: 'attached', timeout: 10000 })
  await page.waitForTimeout(600)
  await snap(page, '1-gratitude-tree-light.png')

  // 2. Tree view (Dark)
  await page.evaluate(async () => {
    document.documentElement.classList.add('dark')
  })
  await page.waitForTimeout(400)
  await snap(page, '2-gratitude-tree-dark.png')
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
  await page.waitForTimeout(300)

  // 3. List view with filters
  await clickBtn(page, 'List')
  await page.waitForSelector('text=All types', { state: 'attached', timeout: 10000 })
  await page.waitForTimeout(400)
  await snap(page, '3-gratitude-list-view.png')

  // 4. Drawing leaf detail modal
  await page.getByText('Our house and sunshine!').first().evaluate((el) => el.click())
  await page.waitForSelector('img[alt="Our house and sunshine!"]', { state: 'attached', timeout: 10000 })
  await page.waitForTimeout(400)
  await snap(page, '4-gratitude-leaf-modal.png')
  await clickBtn(page, 'Close')
  await page.waitForTimeout(250)

  // 5. Drawing composer dialog (1600x960)
  await clickBtn(page, 'Add Leaf')
  await page.waitForSelector('text=Who is sharing?', { state: 'attached', timeout: 10000 })
  await clickBtn(page, 'Draw')
  await page.waitForTimeout(400)
  const composerBox = await page.evaluate(() => {
    const h = [...document.querySelectorAll('h3')].find((el) => el.textContent?.includes('Gratitude Leaf'))
    const card = h?.closest('div.relative')
    const rect = card?.getBoundingClientRect()
    const canvas = card?.querySelector('canvas')?.getBoundingClientRect()
    return {
      winW: window.innerWidth,
      winH: window.innerHeight,
      cardW: Math.round(rect?.width ?? 0),
      cardH: Math.round(rect?.height ?? 0),
      areaPct: rect ? Math.round(((rect.width * rect.height) / (window.innerWidth * window.innerHeight)) * 100) : 0,
      canvasW: Math.round(canvas?.width ?? 0),
      canvasH: Math.round(canvas?.height ?? 0),
      cardScrollH: card?.scrollHeight ?? 0,
      cardClientH: card?.clientHeight ?? 0
    }
  })
  console.log('COMPOSER_BOX_1600:', JSON.stringify(composerBox))
  await snap(page, '5-gratitude-composer-draw.png')

  // 5b. Drawing composer dialog at 1280x800
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setContentSize(1280, 800)
    win.center()
  })
  await page.waitForTimeout(400)
  const composerBox1280 = await page.evaluate(() => {
    const h = [...document.querySelectorAll('h3')].find((el) => el.textContent?.includes('Gratitude Leaf'))
    const card = h?.closest('div.relative')
    const rect = card?.getBoundingClientRect()
    const canvas = card?.querySelector('canvas')?.getBoundingClientRect()
    return {
      winW: window.innerWidth,
      winH: window.innerHeight,
      cardW: Math.round(rect?.width ?? 0),
      cardH: Math.round(rect?.height ?? 0),
      areaPct: rect ? Math.round(((rect.width * rect.height) / (window.innerWidth * window.innerHeight)) * 100) : 0,
      canvasW: Math.round(canvas?.width ?? 0),
      canvasH: Math.round(canvas?.height ?? 0),
      cardScrollH: card?.scrollHeight ?? 0,
      cardClientH: card?.clientHeight ?? 0
    }
  })
  console.log('COMPOSER_BOX_1280:', JSON.stringify(composerBox1280))
  await snap(page, '5b-gratitude-composer-draw-1280.png')

  await clickBtn(page, 'Cancel')
  await page.waitForTimeout(250)

  // 6. Narrow 1280x800 Home screen with Gratitude Tree tile + 9-tab header overflow check
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setContentSize(1280, 800)
    win.center()
  })
  await clickBtn(page, 'Home')
  await page.waitForSelector('[data-tile-type="gratitudeTree"]', { state: 'attached', timeout: 10000 })
  await page.waitForTimeout(600)
  const overflow = await page.evaluate(() => {
    const header = document.querySelector('header')
    return {
      winW: window.innerWidth,
      docW: document.documentElement.scrollWidth,
      headerScroll: header?.scrollWidth ?? 0,
      headerClient: header?.clientWidth ?? 0
    }
  })
  console.log('1280_CHECK:', JSON.stringify(overflow))
  await snap(page, '6-home-gratitude-tile-1280.png')

  // 7 & 8. Phone Companion Gratitude Tree (Light & Dark)
  await app.evaluate(
    ({ BrowserWindow }, { port, tok }) => {
      const win = new BrowserWindow({ width: 390, height: 820, show: true })
      win.webContents.setBackgroundThrottling(false)
      void win.loadURL(`http://127.0.0.1:${port}/#t=${tok}`)
    },
    { port: COMPANION_PORT, tok: token }
  )
  const phone = await app.waitForEvent('window', { timeout: 10000 })
  await phone.getByRole('button', { name: /Tree/ }).click()
  await phone.waitForSelector('text=Gratitude Tree', { state: 'attached', timeout: 10000 })
  await phone.emulateMedia({ colorScheme: 'light' })
  await phone.waitForTimeout(500)
  await phone.screenshot({ path: join(outDir, '7-companion-gratitude-light.png') })

  await phone.emulateMedia({ colorScheme: 'dark' })
  await phone.waitForTimeout(500)
  await phone.screenshot({ path: join(outDir, '8-companion-gratitude-dark.png') })

  console.log('Gratitude screenshots written to', outDir)
} finally {
  await app.close().catch(() => {})
  server.close()
  rmSync(userData, { recursive: true, force: true })
}
