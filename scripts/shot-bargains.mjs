// Captures 7 Bargain Finds screenshots (kiosk light/dark, expired filter, composer modal,
// 1280x800 Home tile + header overflow check, phone companion light/dark + 8-tab nav check).
// Usage: node scripts/shot-bargains.mjs [outputDir]
import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const electronPath = require('electron')
const outDir = process.argv[2] ?? 'shots/bargains'
mkdirSync(outDir, { recursive: true })

const remotePosts = []

const server = createServer((req, res) => {
  const url = req.url ?? '/'
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8')
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    if (req.method === 'POST' && url === '/api/v1/auth/join') {
      return send(201, {
        household_id: 'hh-alex',
        group_id: 'g-1',
        group_name: 'Smith Family',
        display_name: "Alex's Family",
        token: 'bargains-token'
      })
    }
    if (url === '/api/v1/bargains/posts' && req.method === 'GET') {
      const stores = [...new Set(remotePosts.map((p) => p.store).filter(Boolean))]
      return send(200, { posts: remotePosts, stores })
    }
    if (url === '/api/v1/bargains/posts' && req.method === 'POST') {
      const body = JSON.parse(raw || '{}')
      const created = {
        id: body.id,
        household_id: 'hh-alex',
        household_name: "Alex's Family",
        is_mine: true,
        mode: body.mode,
        item_name: body.item_name ?? null,
        store: body.store ?? null,
        price: body.price ?? null,
        coupon_code: body.coupon_code ?? null,
        notes: body.notes ?? null,
        body_text: body.body_text ?? null,
        photo_mime: body.photo_data_url ? 'image/png' : null,
        has_photo: Boolean(body.photo_data_url),
        is_ongoing: Boolean(body.is_ongoing),
        expires_at: body.expires_at ?? null,
        ended_at: null,
        ended_by_name: null,
        created_at: body.created_at ?? new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
      remotePosts.unshift(created)
      return send(201, created)
    }
    if (url.endsWith('/end') && req.method === 'POST') {
      const id = url.split('/')[4]
      const target = remotePosts.find((p) => p.id === id)
      if (!target) return send(404, { detail: 'not found' })
      target.ended_at = new Date().toISOString()
      target.ended_by_name = "Sam's Family"
      target.updated_at = new Date().toISOString()
      return send(200, target)
    }
    send(404, { detail: 'not found' })
  })
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const hubUrl = `http://127.0.0.1:${server.address().port}`
const userData = mkdtempSync(join(tmpdir(), 'osl-bargains-shot-'))
const COMPANION_PORT = 8429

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

      // Generate a clean sample product card image
      const c = document.createElement('canvas')
      c.width = 400
      c.height = 400
      const ctx = c.getContext('2d')
      ctx.fillStyle = '#FFE8E6'
      ctx.fillRect(0, 0, 400, 400)
      ctx.fillStyle = '#E5484D'
      ctx.beginPath()
      ctx.arc(200, 210, 110, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#46A758'
      ctx.beginPath()
      ctx.ellipse(200, 95, 55, 24, -0.3, 0, Math.PI * 2)
      ctx.fill()
      const photoUrl = c.toDataURL('image/png')

      await inv('people:create', { name: 'Alex', color: '#0091FF', role: 'parent' })
      await inv('people:create', { name: 'Sam', color: '#D6409F', role: 'parent' })
      await inv('people:create', { name: 'Casey', color: '#46A758', role: 'child' })
      await inv('people:create', { name: 'Riley', color: '#F76B15', role: 'child' })

      await inv('familyHub:join', {
        serverUrl: hubUrl,
        inviteCode: 'FAMILY-2026',
        displayName: "Alex's Family"
      })

      await inv('bargains:create', {
        mode: 'structured',
        itemName: 'Organic Strawberries (2 lb)',
        store: 'Costco',
        price: '$4.49',
        couponCode: 'BERRY2',
        notes: 'Fresh crate near the back walk-in cooler.',
        photoDataUrl: photoUrl
      })
      await inv('bargains:create', {
        mode: 'note',
        store: 'WinCo',
        bodyText: 'Bulk rolled oats and pasta are half the price of boxed brands this week!',
        isOngoing: true
      })
      await inv('bargains:create', {
        mode: 'structured',
        itemName: 'Greek Yogurt (32 oz)',
        store: "Trader Joe's",
        price: '$3.29',
        isOngoing: true
      })
      const ended = await inv('bargains:create', {
        mode: 'structured',
        itemName: 'Sourdough Boule',
        store: 'Costco',
        price: '$3.99',
        notes: 'Bakery table — sold out Sunday afternoon.'
      })
      await inv('bargains:markEnded', { id: ended.id })

      await inv('settings:set', {
        patch: {
          theme: 'light',
          defaultView: 'home',
          companion: { enabled: true, port: companionPort },
          homeLayout: [
            { id: 'bf-today', type: 'todayEvents', x: 0, y: 0, w: 4, h: 6 },
            { id: 'bf-week', type: 'weekAgenda', x: 4, y: 0, w: 4, h: 6 },
            { id: 'bf-deals', type: 'bargainFinds', x: 8, y: 0, w: 4, h: 6 }
          ]
        }
      })

      await new Promise((r) => setTimeout(r, 300))
      const issued = await inv('companion:issueToken', undefined)
      return issued.url.split('#t=')[1]
    },
    { hubUrl, companionPort: COMPANION_PORT }
  )

  await page.reload()
  await page.waitForSelector('header', { state: 'attached', timeout: 20000 })
  await page.waitForTimeout(600)

  // 1. Deals view (Light)
  await clickBtn(page, 'Deals')
  await page.waitForSelector('text=Organic Strawberries (2 lb)', { state: 'attached', timeout: 10000 })
  await page.waitForTimeout(500)
  await snap(page, '1-bargains-light.png')

  // 2. Deals view (Dark)
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await page.waitForTimeout(400)
  await snap(page, '2-bargains-dark.png')
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
  await page.waitForTimeout(300)

  // 3. Expired filter
  await page.getByRole('button', { name: /Expired/ }).first().evaluate((el) => el.click())
  await page.waitForSelector('text=Sourdough Boule', { state: 'attached', timeout: 10000 })
  await page.waitForTimeout(350)
  await snap(page, '3-bargains-expired.png')

  // 4. Composer modal
  await page.getByRole('button', { name: /Share a Deal/ }).first().evaluate((el) => el.click())
  await page.waitForSelector('text=Item Name', { state: 'attached', timeout: 10000 })
  await page.waitForTimeout(350)
  await snap(page, '4-bargains-composer.png')
  await clickBtn(page, 'Cancel')
  await page.waitForTimeout(250)

  // 5. 1280x800 Home screen with Bargain Finds tile + header overflow check
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setContentSize(1280, 800)
    win.center()
  })
  await clickBtn(page, 'Home')
  await page.waitForSelector('[data-tile-type="bargainFinds"]', { state: 'attached', timeout: 10000 })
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
  await snap(page, '5-home-bargains-tile-1280.png')

  // 6 & 7. Phone Companion Deals (Light & Dark) + 8-tab nav overflow check
  await app.evaluate(
    ({ BrowserWindow }, { port, tok }) => {
      const win = new BrowserWindow({ width: 390, height: 820, show: true })
      win.webContents.setBackgroundThrottling(false)
      void win.loadURL(`http://127.0.0.1:${port}/#t=${tok}`)
    },
    { port: COMPANION_PORT, tok: token }
  )
  const phone = await app.waitForEvent('window', { timeout: 10000 })
  await phone.getByRole('button', { name: /Deals/ }).click()
  await phone.waitForSelector('text=Bargain Finds', { state: 'attached', timeout: 10000 })
  await phone.emulateMedia({ colorScheme: 'light' })
  await phone.waitForTimeout(500)
  const navCheck = await phone.evaluate(() => {
    const nav = document.querySelector('nav')
    return {
      winW: window.innerWidth,
      docW: document.documentElement.scrollWidth,
      navScroll: nav?.scrollWidth ?? 0,
      navClient: nav?.clientWidth ?? 0
    }
  })
  console.log('PHONE_NAV_CHECK:', JSON.stringify(navCheck))
  await phone.screenshot({ path: join(outDir, '6-companion-bargains-light.png') })

  await phone.emulateMedia({ colorScheme: 'dark' })
  await phone.waitForTimeout(500)
  await phone.screenshot({ path: join(outDir, '7-companion-bargains-dark.png') })

  console.log('Bargains screenshots written to', outDir)
} finally {
  await app.close().catch(() => {})
  server.close()
  rmSync(userData, { recursive: true, force: true })
}
