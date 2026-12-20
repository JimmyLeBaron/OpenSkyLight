// Exhaustive visual & overflow verification across text scales (85%..135%) and views.
// Usage: node scripts/shot-text-scale.mjs [outputDir]
import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const electronPath = require('electron')
const outDir = process.argv[2] ?? 'shots/text-scale'
mkdirSync(outDir, { recursive: true })

// Mock Family Hub returning opted-in 17 / 15 with 2 bonus circles
function monthSummary(month) {
  return {
    month,
    opted_in: true,
    my_target: 4,
    my_completed: 6,
    last_month_target: 4,
    pooled_target: 15,
    pooled_completed: 17
  }
}

const server = createServer((req, res) => {
  const url = req.url ?? '/'
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  if (req.method === 'POST' && url === '/api/v1/auth/join') {
    return send(201, {
      household_id: 'hh-scale',
      group_id: 'g-scale',
      group_name: 'Smith Family',
      display_name: "Alex's Family",
      token: 'scale-token'
    })
  }
  const m = url.match(/^\/api\/v1\/temple\/months\/(\d{4}-\d{2})/)
  if (m) return send(200, monthSummary(m[1]))
  if (url === '/api/v1/temple/months') return send(200, { months: [new Date().toISOString().slice(0, 7)] })
  send(404, { detail: 'not found' })
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const hubUrl = `http://127.0.0.1:${server.address().port}`

const userData = mkdtempSync(join(tmpdir(), 'osl-scale-shot-'))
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

const issues = []

async function checkOverflow(page, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth
    const header = document.querySelector('header')
    const headerOverflow = header ? header.scrollWidth - header.clientWidth : 0
    return {
      innerWidth: window.innerWidth,
      docScrollWidth: document.documentElement.scrollWidth,
      docOverflow,
      headerScrollWidth: header?.scrollWidth ?? 0,
      headerClientWidth: header?.clientWidth ?? 0,
      headerOverflow
    }
  })
  const flag = res.docOverflow > 2 || res.headerOverflow > 2 ? 'OVERFLOW' : 'OK'
  console.log(
    `[${flag}] ${label}: win=${res.innerWidth} doc=${res.docScrollWidth}(+${res.docOverflow}) header=${res.headerScrollWidth}/${res.headerClientWidth}(+${res.headerOverflow})`
  )
  if (flag === 'OVERFLOW') issues.push({ label, ...res })
}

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
      const img = await win.webContents.capturePage()
      return img.toPNG().toString('base64')
    })
    writeFileSync(full, Buffer.from(b64, 'base64'))
  }
}

async function setScale(page, scale) {
  await page.evaluate(async (textScale) => {
    await window.osl.invoke('settings:set', { patch: { textScale } })
    document.documentElement.style.setProperty('--app-text-scale', String(textScale))
  }, scale)
  await page.waitForTimeout(350)
}

async function resize(w, h) {
  await app.evaluate(
    ({ BrowserWindow }, { w, h }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.setContentSize(w, h)
      win.center()
    },
    { w, h }
  )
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
  await page.waitForTimeout(500)

  // Seed rich data across EVERY view
  await page.evaluate(async ({ hubUrl }) => {
    const inv = async (ch, p) => {
      const res = await window.osl.invoke(ch, p)
      if (!res.ok) throw new Error(`${ch}: ${res.error?.message}`)
      return res.data
    }
    const pad = (n) => String(n).padStart(2, '0')
    const now = new Date()
    const ym = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`
    const todayIso = `${ym}-${pad(now.getDate())}`
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const at = (dayOff, h, m = 0) => {
      const d = new Date()
      d.setDate(d.getDate() + dayOff)
      d.setHours(h, m, 0, 0)
      return d.toISOString()
    }

    const alex = await inv('people:create', { name: 'Alex', color: '#0091FF', role: 'parent' })
    const sarah = await inv('people:create', { name: 'Sarah', color: '#D6409F', role: 'parent' })
    const emma = await inv('people:create', { name: 'Emma', color: '#46A758', role: 'child' })
    const leo = await inv('people:create', { name: 'Leo', color: '#F76B15', role: 'child' })

    const cals = await inv('calendars:list', undefined)
    const cal = cals[0].id
    await inv('events:create', { calendarId: cal, title: 'Soccer Practice', start: at(0, 16), end: at(0, 17), tz: zone, allDay: false, personIds: [emma.id], recurrence: null })
    await inv('events:create', { calendarId: cal, title: 'Piano Lesson', start: at(0, 17, 30), end: at(0, 18, 30), tz: zone, allDay: false, personIds: [leo.id], recurrence: null })
    await inv('events:create', { calendarId: cal, title: 'Family Dinner', start: at(0, 18, 30), end: at(0, 19, 30), tz: zone, allDay: false, personIds: [alex.id, sarah.id, emma.id, leo.id], recurrence: null })
    await inv('events:create', { calendarId: cal, title: 'Temple Session', start: at(2, 19), end: at(2, 21), tz: zone, allDay: false, personIds: [alex.id, sarah.id], recurrence: null })
    await inv('events:create', { calendarId: cal, title: 'School Assembly', start: at(1, 10), end: at(1, 11), tz: zone, allDay: false, personIds: [emma.id, leo.id], recurrence: null })

    // Meals
    await inv('meals:set', { date: todayIso, slot: 'breakfast', text: 'Pancakes' })
    await inv('meals:set', { date: todayIso, slot: 'lunch', text: 'Grilled cheese' })
    await inv('meals:set', { date: todayIso, slot: 'dinner', text: 'Taco night' })

    // Chores
    const c1 = await inv('chores:create', { title: 'Make bed', personId: emma.id, starsValue: 1, recurrence: { freq: 'daily' } })
    await inv('chores:create', { title: 'Practice piano', personId: leo.id, starsValue: 2, recurrence: { freq: 'daily' } })
    await inv('chores:create', { title: 'Empty dishwasher', personId: emma.id, starsValue: 2, recurrence: { freq: 'daily' } })
    await inv('chores:complete', { choreId: c1.id, date: todayIso })

    // Lists
    const groceries = await inv('lists:create', { name: 'Groceries', color: '#46A758', kind: 'grocery' })
    for (const item of ['Milk', 'Eggs', 'Tortillas', 'Apples', 'Cheddar cheese']) {
      await inv('listItems:add', { listId: groceries.id, text: item })
    }
    const todos = await inv('lists:create', { name: 'House To-Do', color: '#0091FF', kind: 'todo' })
    for (const item of ['Change furnace filter', 'Return library books', 'Call plumber']) {
      await inv('listItems:add', { listId: todos.id, text: item })
    }

    // Family Hub & Goals
    await inv('familyHub:join', { serverUrl: hubUrl, inviteCode: 'FAMILY-2026', displayName: "Alex's Family" })
    const tracks = await inv('goals:listScriptureTracks', undefined)
    const familyTrack = tracks[0]
    const alexTrack = await inv('goals:createScriptureTrack', { label: 'Alex', personId: alex.id, color: alex.color })
    const sarahTrack = await inv('goals:createScriptureTrack', { label: 'Sarah', personId: sarah.id, color: sarah.color })
    const coupleTrack = await inv('goals:createScriptureTrack', { label: "Couple's Study", personId: null, color: '#6E56CF' })

    const todayDay = now.getDate()
    const log = async (id, days) => {
      for (const d of days) if (d >= 1 && d <= todayDay) await inv('goals:toggleScriptureLog', { trackId: id, date: `${ym}-${pad(d)}` })
    }
    await log(familyTrack.id, [todayDay, todayDay - 1, todayDay - 2, todayDay - 3, 1, 2, 4, 6, 8, 10, 12])
    await log(alexTrack.id, [todayDay, todayDay - 1, todayDay - 2, 1, 3, 5, 7, 9, 11])
    await log(sarahTrack.id, [todayDay - 1, todayDay - 2, 2, 3, 6, 10, 12])
    await log(coupleTrack.id, [todayDay, todayDay - 1, 4, 8, 12])

    // Home layout exercising all key tiles including Meals, Chores, Temple, Scripture
    const homeLayout = [
      { id: 'ts-today', type: 'todayEvents', x: 0, y: 0, w: 3, h: 6 },
      { id: 'ts-week', type: 'weekAgenda', x: 3, y: 0, w: 5, h: 4 },
      { id: 'ts-meals', type: 'meals', x: 3, y: 4, w: 2, h: 2 },
      { id: 'ts-chores', type: 'choresProgress', x: 5, y: 4, w: 3, h: 2 },
      { id: 'ts-temple', type: 'templeGoal', x: 8, y: 0, w: 4, h: 3 },
      { id: 'ts-scripture', type: 'scriptureStudy', x: 8, y: 3, w: 4, h: 3 }
    ]

    await inv('settings:set', {
      patch: { theme: 'light', textScale: 1, defaultView: 'home', homeLayout }
    })
  }, { hubUrl })

  await page.reload()
  await page.waitForSelector('header', { state: 'attached', timeout: 20000 })
  await page.waitForTimeout(700)

  // Goals across 85%, 100%, 120%, 135%
  await clickBtn(page, 'Goals')
  await page.waitForSelector('text=Shared Temple Attendance', { state: 'attached', timeout: 10000 })
  for (const [scale, file] of [
    [0.85, 'scale-085-goals.png'],
    [1.0, 'scale-100-goals.png'],
    [1.2, 'scale-120-goals.png'],
    [1.35, 'scale-135-goals.png']
  ]) {
    await setScale(page, scale)
    await checkOverflow(page, file)
    await snap(page, file)
  }

  // Home 100% and 135% (1600x960)
  await clickBtn(page, 'Home')
  await page.waitForSelector('[data-tile-type="templeGoal"]', { state: 'attached', timeout: 10000 })
  await setScale(page, 1.0)
  await checkOverflow(page, 'scale-100-home.png')
  await snap(page, 'scale-100-home.png')

  await setScale(page, 1.35)
  await checkOverflow(page, 'scale-135-home.png')
  await snap(page, 'scale-135-home.png')

  // Week, Month, Chores, Lists at 135% (1600x960)
  for (const [nav, file] of [
    ['Week', 'scale-135-week.png'],
    ['Month', 'scale-135-month.png'],
    ['Chores', 'scale-135-chores.png'],
    ['Lists', 'scale-135-lists.png']
  ]) {
    await clickBtn(page, nav)
    await page.waitForTimeout(500)
    await checkOverflow(page, file)
    await snap(page, file)
  }

  // Settings -> General showing Text Size control at 135%
  await clickBtn(page, 'Settings')
  await page.waitForSelector('text=Family', { state: 'attached', timeout: 10000 })
  await clickBtn(page, 'General')
  await page.waitForSelector('text=Text size', { state: 'attached', timeout: 10000 })
  await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('div, label, span')).find((n) => n.textContent?.trim() === 'Text size')
    el?.scrollIntoView({ block: 'center' })
  })
  await page.waitForTimeout(400)
  await checkOverflow(page, 'scale-135-settings.png')
  await snap(page, 'scale-135-settings.png')
  await page.getByRole('button', { name: 'Close', exact: true }).first().evaluate((el) => el.click()).catch(() => {})
  await page.waitForTimeout(300)

  // Narrow 1280x800 stress test at 135%
  await resize(1280, 800)
  await clickBtn(page, 'Home')
  await page.waitForTimeout(600)
  await checkOverflow(page, 'scale-135-home-1280.png')
  await snap(page, 'scale-135-home-1280.png')

  if (issues.length > 0) {
    console.log('OVERFLOW_ISSUES:', JSON.stringify(issues, null, 2))
  } else {
    console.log('NO_OVERFLOW_ISSUES')
  }
  console.log('Text scale screenshots written to', outDir)
} finally {
  await app.close().catch(() => {})
  server.close()
  rmSync(userData, { recursive: true, force: true })
}
