// Captures Family Goals UI screenshots (kiosk + Home tiles + dark bonus + companion)
// using an isolated temp userData dir and an in-process mock Family Hub server.
// Usage: node scripts/shot-goals.mjs [outputDir]
import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const electronPath = require('electron')
const outDir = process.argv[2] ?? 'shots/goals'
mkdirSync(outDir, { recursive: true })

// ---- In-process mock Family Hub API ---------------------------------------
const hubState = {
  optedIn: false,
  myTarget: null,
  myCompleted: 3, // realistic household progress once opted in
  lastMonthTarget: 4,
  siblingTarget: 11,
  siblingCompleted: 9
}

function readJson(req) {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {})
      } catch {
        resolve({})
      }
    })
  })
}

function monthSummary(month) {
  if (!hubState.optedIn) {
    return {
      month,
      opted_in: false,
      my_target: null,
      my_completed: 0,
      last_month_target: hubState.lastMonthTarget,
      pooled_target: null,
      pooled_completed: null
    }
  }
  return {
    month,
    opted_in: true,
    my_target: hubState.myTarget,
    my_completed: hubState.myCompleted,
    last_month_target: hubState.lastMonthTarget,
    pooled_target: hubState.siblingTarget + hubState.myTarget,
    pooled_completed: hubState.siblingCompleted + hubState.myCompleted
  }
}

const server = createServer(async (req, res) => {
  const url = req.url ?? '/'
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }

  if (req.method === 'POST' && url === '/api/v1/auth/join') {
    const body = await readJson(req)
    return send(201, {
      household_id: 'hh-shot',
      group_id: 'g-shot',
      group_name: 'Smith Family',
      display_name: body.display_name ?? "Alex's Family",
      token: 'shot-token'
    })
  }

  const goalMatch = url.match(/^\/api\/v1\/temple\/months\/(\d{4}-\d{2})\/goal$/)
  if (req.method === 'PUT' && goalMatch) {
    const body = await readJson(req)
    hubState.optedIn = true
    hubState.myTarget = Number(body.target_count) || 4
    return send(200, monthSummary(goalMatch[1]))
  }

  const adjustMatch = url.match(/^\/api\/v1\/temple\/months\/(\d{4}-\d{2})\/adjust$/)
  if (req.method === 'POST' && adjustMatch) {
    const body = await readJson(req)
    const delta = Number(body.delta) === -1 ? -1 : 1
    hubState.myCompleted = Math.max(0, hubState.myCompleted + delta)
    return send(200, monthSummary(adjustMatch[1]))
  }

  const monthMatch = url.match(/^\/api\/v1\/temple\/months\/(\d{4}-\d{2})$/)
  if (req.method === 'GET' && monthMatch) {
    return send(200, monthSummary(monthMatch[1]))
  }

  if (req.method === 'GET' && url === '/api/v1/temple/months') {
    return send(200, { months: hubState.optedIn ? [new Date().toISOString().slice(0, 7)] : [] })
  }

  send(404, { detail: `Unhandled ${req.method} ${url}` })
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const addr = server.address()
const hubUrl = `http://127.0.0.1:${addr.port}`

const userData = mkdtempSync(join(tmpdir(), 'osl-goals-shot-'))
const launchArgs = [
  'out/main/index.js',
  '--windowed',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding'
]
if (process.env.WAYLAND_DISPLAY && !process.env.DISPLAY) {
  launchArgs.push('--ozone-platform=wayland')
}

const app = await electron.launch({
  executablePath: electronPath,
  args: launchArgs,
  env: { ...process.env, OSL_USER_DATA: userData }
})

const COMPANION_PORT = 8426

try {
  const page = await app.firstWindow()
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console.log(`[console:${m.type()}]`, m.text())
  })
  page.on('pageerror', (e) => console.log('[pageerror]', e.message))
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.webContents.setBackgroundThrottling(false)
    win.setContentSize(1600, 960)
    win.center()
  })
  await page.waitForSelector('header', { state: 'attached', timeout: 20000 })
  await page.waitForTimeout(600)

  const token = await page.evaluate(
    async ({ hubUrl, companionPort }) => {
      const inv = async (ch, p) => {
        const res = await window.osl.invoke(ch, p)
        if (!res.ok) throw new Error(`${ch}: ${res.error?.message}`)
        return res.data
      }

      const pad = (n) => String(n).padStart(2, '0')
      const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
      const now = new Date()
      const todayIso = localDate(now)
      const year = now.getFullYear()
      const monthIdx = now.getMonth()
      const ym = `${year}-${pad(monthIdx + 1)}`
      const dayInMonth = (dayNum) => `${ym}-${pad(dayNum)}`

      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
      const at = (h, m = 0) => {
        const d = new Date()
        d.setHours(h, m, 0, 0)
        return d.toISOString()
      }

      // Seed people
      const alex = await inv('people:create', { name: 'Alex', color: '#0091FF', role: 'parent' })
      const sarah = await inv('people:create', { name: 'Sarah', color: '#D6409F', role: 'parent' })
      const emma = await inv('people:create', { name: 'Emma', color: '#46A758', role: 'child' })
      const leo = await inv('people:create', { name: 'Leo', color: '#F76B15', role: 'child' })

      // Seed a couple of events so the Home screen looks natural
      const cals = await inv('calendars:list', undefined)
      await inv('events:create', {
        calendarId: cals[0].id,
        title: 'Family Dinner',
        start: at(18),
        end: at(19),
        tz: zone,
        allDay: false,
        personIds: [alex.id, sarah.id, emma.id, leo.id],
        recurrence: null
      })
      await inv('events:create', {
        calendarId: cals[0].id,
        title: 'Soccer Practice',
        start: at(16),
        end: at(17),
        tz: zone,
        allDay: false,
        personIds: [emma.id],
        recurrence: null
      })

      // Connect mock Family Hub
      await inv('familyHub:join', {
        serverUrl: hubUrl,
        inviteCode: 'FAMILY-2026',
        displayName: "Alex's Family"
      })

      // Seed Scripture Study tracks
      const tracks = await inv('goals:listScriptureTracks', undefined)
      const familyTrack = tracks[0]
      const alexTrack = await inv('goals:createScriptureTrack', {
        label: 'Alex',
        personId: alex.id,
        color: alex.color
      })
      const sarahTrack = await inv('goals:createScriptureTrack', {
        label: 'Sarah',
        personId: sarah.id,
        color: sarah.color
      })
      const coupleTrack = await inv('goals:createScriptureTrack', {
        label: "Couple's Study",
        personId: null,
        color: '#6E56CF'
      })

      // Log realistic days up through today
      const todayDay = now.getDate()
      const logDays = async (trackId, days) => {
        for (const d of days) {
          if (d >= 1 && d <= todayDay) {
            await inv('goals:toggleScriptureLog', { trackId, date: dayInMonth(d) })
          }
        }
      }

      const recent5 = [todayDay, todayDay - 1, todayDay - 2, todayDay - 3, todayDay - 4]
      await logDays(familyTrack.id, [...recent5, 1, 2, 4, 6, 8, 10, 12])
      await logDays(alexTrack.id, [...[todayDay, todayDay - 1, todayDay - 2], 1, 3, 5, 7, 9, 11, 13, 14])
      await logDays(sarahTrack.id, [...[todayDay - 1, todayDay - 2, todayDay - 3], 2, 3, 5, 6, 9, 10, 12, 13])
      await logDays(coupleTrack.id, [...[todayDay, todayDay - 1], 3, 6, 10, 14])

      // Configure Home layout with Temple Goal & Scripture Study tiles
      const homeLayout = [
        { id: 'shot-todayEvents', type: 'todayEvents', x: 0, y: 0, w: 4, h: 6 },
        { id: 'shot-weekAgenda', type: 'weekAgenda', x: 4, y: 0, w: 4, h: 6 },
        { id: 'shot-templeGoal', type: 'templeGoal', x: 8, y: 0, w: 4, h: 3 },
        { id: 'shot-scriptureStudy', type: 'scriptureStudy', x: 8, y: 3, w: 4, h: 3 }
      ]

      await inv('settings:set', {
        patch: {
          theme: 'light',
          defaultView: 'home',
          homeLayout,
          companion: { enabled: true, port: companionPort }
        }
      })

      await new Promise((r) => setTimeout(r, 400))
      const issued = await inv('companion:issueToken', undefined)
      return { token: issued.url.split('#t=')[1], todayIso }
    },
    { hubUrl, companionPort: COMPANION_PORT }
  )

  await page.reload()
  await page.waitForSelector('header', { state: 'attached', timeout: 20000 })
  await page.waitForTimeout(600)

  // 1. Goals page — gated opt-in card (Light)
  await page.getByRole('button', { name: 'Goals', exact: true }).click()
  await page.waitForSelector('text=Shared Temple Attendance', { timeout: 10000 })
  await page.waitForSelector('text=Opt In & Show Grid', { timeout: 10000 })
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(outDir, '1-goals-optin-light.png') })

  // 2. Goals page — opted-in active grid 12 / 15 (Light)
  await page.getByRole('button', { name: 'Opt In & Show Grid' }).click()
  await page.waitForSelector('text=Your household:', { timeout: 10000 })
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(outDir, '2-goals-active-light.png') })

  // 3. Goals page — Dark theme + bonus gold overflow 17 / 15 (+2 bonus)
  await page.evaluate(async () => {
    await window.osl.invoke('settings:set', { patch: { theme: 'dark' } })
  })
  await page.waitForTimeout(400)
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: '+1 Temple Trip' }).click()
    await page.waitForTimeout(250)
  }
  await page.waitForSelector('text=+2 bonus', { timeout: 10000 })
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(outDir, '3-goals-bonus-dark.png') })

  // 4. Home screen with live Temple Goal & Scripture Study tiles (Light)
  await page.evaluate(async () => {
    await window.osl.invoke('settings:set', { patch: { theme: 'light' } })
  })
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await page.waitForSelector('[data-tile-type="templeGoal"]', { timeout: 10000 })
  await page.waitForSelector('[data-tile-type="scriptureStudy"]', { timeout: 10000 })
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(outDir, '4-home-goals-tiles.png') })

  // 4b. Square Temple Goal tile (3x3) + narrow 2-wide Scripture Study tile (2x3)
  await page.evaluate(async () => {
    await window.osl.invoke('settings:set', {
      patch: {
        homeLayout: [
          { id: 'shot-todayEvents', type: 'todayEvents', x: 0, y: 0, w: 4, h: 6 },
          { id: 'shot-weekAgenda', type: 'weekAgenda', x: 4, y: 0, w: 5, h: 6 },
          { id: 'shot-templeGoal', type: 'templeGoal', x: 9, y: 0, w: 3, h: 3 },
          { id: 'shot-scriptureStudy', type: 'scriptureStudy', x: 10, y: 3, w: 2, h: 3 }
        ]
      }
    })
  })
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(outDir, '4b-home-temple-square.png') })

  // 4c. Narrow 2-wide Scripture Study tile at 1280x800
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setContentSize(1280, 800)
    win.center()
  })
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(outDir, '4c-home-scripture-w2-1280.png') })
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setContentSize(1600, 960)
    win.center()
  })
  await page.waitForTimeout(400)

  // 5. Phone Companion Goals page (390x820) with expanded Scripture month grid
  await app.evaluate(
    ({ BrowserWindow }, { port, tok }) => {
      const win = new BrowserWindow({ width: 390, height: 820, show: true })
      win.webContents.setBackgroundThrottling(false)
      void win.loadURL(`http://127.0.0.1:${port}/#t=${tok}`)
    },
    { port: COMPANION_PORT, tok: token.token }
  )
  const phone = await app.waitForEvent('window', { timeout: 10000 })
  await phone.getByRole('button', { name: /Goals/ }).click()
  await phone.waitForSelector('text=Temple Attendance', { timeout: 10000 })
  await phone.waitForTimeout(500)
  const monthBtn = phone.getByRole('button', { name: 'Month', exact: true }).first()
  if ((await monthBtn.count()) > 0) await monthBtn.click()
  await phone.emulateMedia({ colorScheme: 'light' })
  await phone.waitForTimeout(500)
  await phone.screenshot({ path: join(outDir, '5-companion-goals.png') })

  // 6. Phone Companion Goals page (Dark mode)
  await phone.emulateMedia({ colorScheme: 'dark' })
  await phone.waitForTimeout(500)
  await phone.screenshot({ path: join(outDir, '6-companion-goals-dark.png') })

  console.log('Goals screenshots written to', outDir)
} finally {
  await app.close().catch(() => {})
  server.close()
  rmSync(userData, { recursive: true, force: true })
}
