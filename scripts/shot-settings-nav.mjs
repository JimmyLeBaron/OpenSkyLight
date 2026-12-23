// Captures reorganized Header / CalendarSubBar / Kiosk Settings / Companion Settings screenshots
// using an isolated temp userData dir and an in-process mock Family Hub server.
// Usage: node scripts/shot-settings-nav.mjs [outputDir]
import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const electronPath = require('electron')
const outDir = process.argv[2] ?? 'shots/settings-nav'
mkdirSync(outDir, { recursive: true })

// ---- In-process mock Family Hub API ---------------------------------------
const server = createServer((req, res) => {
  const url = req.url ?? '/'
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  if (req.method === 'POST' && url === '/api/v1/auth/join') {
    return send(201, {
      household_id: 'hh-nav',
      group_id: 'g-nav',
      group_name: 'Smith Family',
      display_name: "Alex's Family",
      token: 'nav-token'
    })
  }
  const m = url.match(/^\/api\/v1\/temple\/months\/(\d{4}-\d{2})/)
  if (m) {
    return send(200, {
      month: m[1],
      opted_in: true,
      my_target: 4,
      my_completed: 2,
      last_month_target: 4,
      pooled_target: 15,
      pooled_completed: 9
    })
  }
  if (url === '/api/v1/temple/months') return send(200, { months: [new Date().toISOString().slice(0, 7)] })
  if (url.startsWith('/api/v1/gratitude/privacy')) return send(200, { public: true })
  if (url.startsWith('/api/v1/gratitude/households')) {
    return send(200, {
      households: [
        { household_id: 'hh-nav', display_name: "Alex's Family", is_self: true, is_public: true, leaf_count: 0 }
      ]
    })
  }
  if (url.startsWith('/api/v1/gratitude/trees/')) {
    return send(200, {
      household_id: 'hh-nav',
      display_name: "Alex's Family",
      year: new Date().getFullYear(),
      is_self: true,
      years: [new Date().getFullYear()],
      leaves: []
    })
  }
  send(404, { detail: `Unhandled ${req.method} ${url}` })
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const hubUrl = `http://127.0.0.1:${server.address().port}`

const userData = mkdtempSync(join(tmpdir(), 'osl-nav-shot-'))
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

const COMPANION_PORT = 8429
const issues = []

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

async function setScale(page, scale) {
  await page.evaluate(async (textScale) => {
    await window.osl.invoke('settings:set', { patch: { textScale } })
    document.documentElement.style.setProperty('--app-text-scale', String(textScale))
  }, scale)
  await page.waitForTimeout(350)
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

  const token = await page.evaluate(
    async ({ hubUrl, companionPort }) => {
      const inv = async (ch, p) => {
        const res = await window.osl.invoke(ch, p)
        if (!res.ok) throw new Error(`${ch}: ${res.error?.message}`)
        return res.data
      }
      const pad = (n) => String(n).padStart(2, '0')
      const now = new Date()
      const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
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
      await inv('events:create', {
        calendarId: cal,
        title: 'Soccer Practice',
        start: at(0, 16),
        end: at(0, 17),
        tz: zone,
        allDay: false,
        personIds: [emma.id],
        recurrence: null
      })
      await inv('events:create', {
        calendarId: cal,
        title: 'Family Dinner',
        start: at(0, 18, 30),
        end: at(0, 19, 30),
        tz: zone,
        allDay: false,
        personIds: [alex.id, sarah.id, emma.id, leo.id],
        recurrence: null
      })
      await inv('events:create', {
        calendarId: cal,
        title: 'Piano Lesson',
        start: at(1, 15, 30),
        end: at(1, 16, 30),
        tz: zone,
        allDay: false,
        personIds: [leo.id],
        recurrence: null
      })

      await inv('meals:set', { date: todayIso, slot: 'breakfast', text: 'Pancakes' })
      await inv('meals:set', { date: todayIso, slot: 'lunch', text: 'Grilled cheese' })
      await inv('meals:set', { date: todayIso, slot: 'dinner', text: 'Taco night' })

      await inv('familyHub:join', {
        serverUrl: hubUrl,
        inviteCode: 'FAMILY-2026',
        displayName: "Alex's Family"
      })

      await inv('settings:set', {
        patch: {
          theme: 'light',
          textScale: 1,
          defaultView: 'home',
          companion: { enabled: true, port: companionPort }
        }
      })

      await new Promise((r) => setTimeout(r, 400))
      const issued = await inv('companion:issueToken', undefined)
      return issued.url.split('#t=')[1]
    },
    { hubUrl, companionPort: COMPANION_PORT }
  )

  await page.reload()
  await page.waitForSelector('header', { state: 'attached', timeout: 20000 })
  await page.waitForTimeout(700)

  // 1. Home view at 1600x960 — 6-tab top header
  await checkOverflow(page, '01-home-header-1600')
  await snap(page, '01-home-header-1600.png')

  // 2. Click Calendar tab — Week view + CalendarSubBar at 1600x960
  await page.getByRole('button', { name: 'Calendar', exact: true }).click()
  await page.waitForSelector('button:has-text("Agenda")', { timeout: 10000 })
  await page.waitForTimeout(500)
  await checkOverflow(page, '02-calendar-week-1600')
  await snap(page, '02-calendar-week-1600.png')

  // 3. Switch to Month, go Home, return to Calendar -> verify lastCalendarView persistence at 1280x800
  await page.getByRole('button', { name: 'Month', exact: true }).click()
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Calendar', exact: true }).click()
  await page.waitForTimeout(400)
  const persistedMonth = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const monthBtn = btns.find((b) => b.textContent?.trim() === 'Month')
    return monthBtn ? monthBtn.className.includes('bg-card') : false
  })
  console.log(`[${persistedMonth ? 'OK' : 'FAIL'}] lastCalendarView persisted Month: ${persistedMonth}`)
  if (!persistedMonth) issues.push({ label: 'lastCalendarView-persistence', ok: false })

  await resize(1280, 800)
  await page.waitForTimeout(500)
  await checkOverflow(page, '03-calendar-month-1280')
  await snap(page, '03-calendar-month-1280.png')

  // 4. Settings -> General (Light) at 1600x960
  await resize(1600, 960)
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.waitForSelector('[role="tablist"][aria-label="Settings sections"]', { timeout: 10000 })
  await page.waitForTimeout(500)
  const settingsTabsCount = await page.locator('[role="tablist"][aria-label="Settings sections"] [role="tab"]').count()
  console.log(`[${settingsTabsCount === 8 ? 'OK' : 'FAIL'}] kiosk settings tabs count: ${settingsTabsCount}`)
  if (settingsTabsCount !== 8) issues.push({ label: 'kiosk-settings-tabs-count', count: settingsTabsCount })
  await checkOverflow(page, '04-settings-general-light')
  const measureSheetHeight = () =>
    page.evaluate(() => {
      const h = Array.from(document.querySelectorAll('h2')).find((el) => el.textContent?.trim() === 'Settings')
      const panel = h?.closest('div.rounded-t-3xl')
      return panel ? Math.round(panel.getBoundingClientRect().height) : 0
    })
  const sheetHeights = { General: await measureSheetHeight() }
  await snap(page, '04-settings-general-light.png')

  // 4b. Scroll to Navigation tabs section and capture toggles
  await page.getByText('Navigation tabs', { exact: true }).scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  await snap(page, '04b-settings-nav-tabs.png')

  // 4c. Toggle Lists and Gratitude Tree off, close Settings, and assert header updates
  await page.getByRole('switch', { name: 'Show Lists tab' }).click()
  await page.getByRole('switch', { name: 'Show Gratitude Tree tab' }).click()
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.waitForTimeout(400)
  const listsHidden = (await page.locator('header').getByRole('button', { name: 'Lists', exact: true }).count()) === 0
  const treeHidden = (await page.locator('header').getByRole('button', { name: 'Tree', exact: true }).count()) === 0
  const coreVisible =
    (await page.locator('header').getByRole('button', { name: 'Home', exact: true }).count()) === 1 &&
    (await page.locator('header').getByRole('button', { name: 'Calendar', exact: true }).count()) === 1 &&
    (await page.locator('header').getByRole('button', { name: 'Chores', exact: true }).count()) === 1 &&
    (await page.locator('header').getByRole('button', { name: 'Goals', exact: true }).count()) === 1 &&
    (await page.locator('header').getByRole('button', { name: 'Recipes' }).count()) === 1
  const toggleOk = listsHidden && treeHidden && coreVisible
  console.log(
    `[${toggleOk ? 'OK' : 'FAIL'}] nav tab toggles hid Lists & Tree: listsHidden=${listsHidden} treeHidden=${treeHidden} coreVisible=${coreVisible}`
  )
  if (!toggleOk) issues.push({ label: 'nav-tab-toggles', listsHidden, treeHidden, coreVisible })
  await snap(page, '04c-header-tabs-toggled.png')

  // Restore all tabs visible and re-open Settings for remaining shots
  await page.evaluate(async () => {
    const res = await window.osl.invoke('settings:set', {
      patch: { visibleTabs: { chores: true, lists: true, goals: true, gratitude: true, bargains: true, recipes: true } }
    })
    if (!res.ok) throw new Error(`restore visibleTabs failed: ${res.error?.message}`)
  })
  await page.waitForTimeout(350)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.waitForSelector('[role="tablist"][aria-label="Settings sections"]', { timeout: 10000 })
  await page.getByText('Appearance', { exact: true }).scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)

  // 5. Settings -> General (Dark) + assert dark-mode scrim actually darkens
  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  await page.waitForTimeout(450)
  const darkScrim = await page.evaluate(() => {
    const bd = document.querySelector('.bg-scrim')
    if (!bd) return { found: false, bg: '' }
    const bg = getComputedStyle(bd).backgroundColor
    const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    if (!m) return { found: true, bg, r: 999, g: 999, b: 999 }
    return { found: true, bg, r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) }
  })
  const scrimIsDark = darkScrim.found && darkScrim.r <= 20 && darkScrim.g <= 20 && darkScrim.b <= 20
  console.log(`[${scrimIsDark ? 'OK' : 'FAIL'}] dark-mode scrim color: ${JSON.stringify(darkScrim)}`)
  if (!scrimIsDark) issues.push({ label: 'dark-mode-scrim', ...darkScrim })
  await snap(page, '05-settings-general-dark.png')
  await page.getByRole('button', { name: 'Light', exact: true }).click()
  await page.waitForTimeout(350)

  // 6. Settings -> Calendars
  await page.getByRole('tab', { name: 'Calendars', exact: true }).click()
  await page.waitForSelector('text=Week starts on', { timeout: 10000 })
  await page.waitForTimeout(400)
  sheetHeights.Calendars = await measureSheetHeight()
  await snap(page, '06-settings-calendars.png')

  // 7. Settings -> Recipes & Meals (Paprika vs Mealie conditional fields)
  await page.getByRole('tab', { name: 'Recipes & Meals', exact: true }).click()
  await page.waitForSelector('text=Default Recipes App', { timeout: 10000 })
  await page.waitForTimeout(400)
  const kioskPaprikaOk =
    (await page.getByText('Paprika Cloud Sync', { exact: true }).count()) === 1 &&
    (await page.getByText('Mealie Server URL', { exact: true }).count()) === 0 &&
    (await page.getByText('Mealie API Token', { exact: true }).count()) === 0
  console.log(`[${kioskPaprikaOk ? 'OK' : 'FAIL'}] kiosk recipes Paprika-only: ${kioskPaprikaOk}`)
  if (!kioskPaprikaOk) issues.push({ label: 'kiosk-recipes-paprika-only' })
  await snap(page, '07-settings-recipes.png')

  await page.getByRole('tabpanel').getByRole('button', { name: 'Mealie', exact: true }).click()
  await page.waitForTimeout(350)
  const kioskMealieOk =
    (await page.getByText('Paprika Cloud Sync', { exact: true }).count()) === 0 &&
    (await page.getByText('Mealie Server URL', { exact: true }).count()) === 1 &&
    (await page.getByText('Mealie API Token', { exact: true }).count()) === 1
  console.log(`[${kioskMealieOk ? 'OK' : 'FAIL'}] kiosk recipes Mealie-only: ${kioskMealieOk}`)
  if (!kioskMealieOk) issues.push({ label: 'kiosk-recipes-mealie-only' })
  await snap(page, '07b-settings-recipes-mealie.png')

  await page.getByRole('tabpanel').getByRole('button', { name: 'Paprika', exact: true }).click()
  await page.waitForTimeout(250)

  // 8. Settings -> Goals
  await page.getByRole('tab', { name: 'Goals', exact: true }).click()
  await page.waitForSelector('text=Shared Temple Attendance', { timeout: 10000 })
  await page.waitForTimeout(400)
  sheetHeights.Goals = await measureSheetHeight()
  await snap(page, '08-settings-goals.png')

  // 9. Settings -> Gratitude Tree
  await page.getByRole('tab', { name: 'Gratitude Tree', exact: true }).click()
  await page.waitForSelector('text=Share tree with extended family', { timeout: 10000 })
  await page.waitForTimeout(400)
  sheetHeights['Gratitude Tree'] = await measureSheetHeight()
  const heightValues = Object.values(sheetHeights)
  const heightSpread = Math.max(...heightValues) - Math.min(...heightValues)
  const heightsPinned = heightValues.every((v) => v > 0) && heightSpread <= 2
  console.log(
    `[${heightsPinned ? 'OK' : 'FAIL'}] settings sheet height pinned across tabs: ${JSON.stringify(sheetHeights)} (spread=${heightSpread}px)`
  )
  if (!heightsPinned) issues.push({ label: 'settings-sheet-height-pinned', sheetHeights, heightSpread })
  await snap(page, '09-settings-gratitude.png')

  // 10. Settings -> General at 1280x800 & textScale = 1.2
  await page.getByRole('tab', { name: 'General', exact: true }).click()
  await page.waitForSelector('text=Display brightness', { timeout: 10000 })
  await setScale(page, 1.2)
  await resize(1280, 800)
  await page.waitForTimeout(500)
  await checkOverflow(page, '10-settings-1280')
  await snap(page, '10-settings-1280.png')

  // Reset scale to 1.0 before opening companion
  await setScale(page, 1.0)

  // 11. Phone Companion Settings — General (Light) + verify single brightness label
  await app.evaluate(
    ({ BrowserWindow }, { port, tok }) => {
      const win = new BrowserWindow({ width: 390, height: 820, show: true })
      win.webContents.setBackgroundThrottling(false)
      void win.loadURL(`http://127.0.0.1:${port}/#t=${tok}`)
    },
    { port: COMPANION_PORT, tok: token }
  )
  const phone = await app.waitForEvent('window', { timeout: 10000 })
  await phone.getByRole('button', { name: /Settings/ }).click()
  await phone.waitForSelector('[role="tablist"][aria-label="Settings sections"]', { timeout: 10000 })
  await phone.emulateMedia({ colorScheme: 'light' })
  await phone.waitForTimeout(600)

  const brightnessLabelCount = await phone.getByText('Display Brightness', { exact: true }).count()
  console.log(
    `[${brightnessLabelCount === 1 ? 'OK' : 'FAIL'}] companion Display Brightness count: ${brightnessLabelCount}`
  )
  if (brightnessLabelCount !== 1) issues.push({ label: 'companion-brightness-count', count: brightnessLabelCount })

  await phone.screenshot({ path: join(outDir, '11-companion-settings-general-light.png') })

  // 11a. Verify outer document cannot scroll past the bottom nav when scrolling Settings to the end
  const scrollCheck = await phone.evaluate(async () => {
    const main = document.querySelector('main')
    const nav = document.querySelector('nav')
    const docOverflow = document.documentElement.scrollHeight - window.innerHeight
    if (main) main.scrollTop = main.scrollHeight
    window.scrollTo(0, 2000)
    await new Promise((r) => setTimeout(r, 200))
    const navBottomDelta = nav ? Math.abs(nav.getBoundingClientRect().bottom - window.innerHeight) : 999
    return {
      docScrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
      docOverflow,
      scrollY: window.scrollY,
      navBottomDelta: Math.round(navBottomDelta)
    }
  })
  const scrollOk = scrollCheck.docOverflow <= 1 && scrollCheck.scrollY === 0 && scrollCheck.navBottomDelta <= 1
  console.log(`[${scrollOk ? 'OK' : 'FAIL'}] companion settings scroll containment: ${JSON.stringify(scrollCheck)}`)
  if (!scrollOk) issues.push({ label: 'companion-scroll-containment', ...scrollCheck })
  await phone.screenshot({ path: join(outDir, '11c-companion-settings-bottom.png') })
  await phone.evaluate(() => {
    const main = document.querySelector('main')
    if (main) main.scrollTop = 0
  })
  await phone.waitForTimeout(200)

  // 11b. Toggle Lists & Gratitude Tree off in Companion Settings and assert bottom nav hides them
  await phone.getByLabel('Show Lists tab').click()
  await phone.waitForTimeout(350)
  await phone.getByLabel('Show Gratitude Tree tab').click()
  await phone.waitForTimeout(450)
  const compListsHidden = (await phone.locator('nav').getByRole('button', { name: 'Lists' }).count()) === 0
  const compTreeHidden = (await phone.locator('nav').getByRole('button', { name: 'Tree' }).count()) === 0
  const compCoreVisible =
    (await phone.locator('nav').getByRole('button', { name: 'Agenda' }).count()) === 1 &&
    (await phone.locator('nav').getByRole('button', { name: 'Settings' }).count()) === 1
  const compToggleOk = compListsHidden && compTreeHidden && compCoreVisible
  console.log(
    `[${compToggleOk ? 'OK' : 'FAIL'}] companion nav hid Lists & Tree: compListsHidden=${compListsHidden} compTreeHidden=${compTreeHidden} compCoreVisible=${compCoreVisible}`
  )
  if (!compToggleOk) issues.push({ label: 'companion-nav-tab-toggles', compListsHidden, compTreeHidden, compCoreVisible })
  await phone.screenshot({ path: join(outDir, '11b-companion-tabs-toggled.png') })

  // Restore Lists & Gratitude Tree tabs
  await phone.getByLabel('Show Lists tab').click()
  await phone.waitForTimeout(350)
  await phone.getByLabel('Show Gratitude Tree tab').click()
  await phone.waitForTimeout(400)

  // 12. Phone Companion Settings — Recipes (Paprika vs Mealie conditional fields)
  await phone.getByRole('tab', { name: 'Recipes', exact: true }).click()
  await phone.waitForSelector('text=Default Recipes App', { timeout: 10000 })
  await phone.waitForTimeout(450)
  const compPaprikaOk =
    (await phone.getByText('Paprika Cloud Sync', { exact: true }).count()) === 1 &&
    (await phone.getByText('Mealie Server URL', { exact: true }).count()) === 0 &&
    (await phone.getByText('Mealie API Token', { exact: true }).count()) === 0
  console.log(`[${compPaprikaOk ? 'OK' : 'FAIL'}] companion recipes Paprika-only: ${compPaprikaOk}`)
  if (!compPaprikaOk) issues.push({ label: 'companion-recipes-paprika-only' })
  await phone.screenshot({ path: join(outDir, '12-companion-settings-recipes-light.png') })

  await phone.locator('label', { hasText: 'Mealie' }).first().click()
  await phone.waitForTimeout(450)
  const compMealieOk =
    (await phone.getByText('Paprika Cloud Sync', { exact: true }).count()) === 0 &&
    (await phone.getByText('Mealie Server URL', { exact: true }).count()) === 1 &&
    (await phone.getByText('Mealie API Token', { exact: true }).count()) === 1
  console.log(`[${compMealieOk ? 'OK' : 'FAIL'}] companion recipes Mealie-only: ${compMealieOk}`)
  if (!compMealieOk) issues.push({ label: 'companion-recipes-mealie-only' })
  await phone.screenshot({ path: join(outDir, '12b-companion-settings-recipes-mealie.png') })

  // 13. Phone Companion Settings — General (Dark)
  await phone.getByRole('tab', { name: 'General', exact: true }).click()
  await phone.emulateMedia({ colorScheme: 'dark' })
  await phone.waitForTimeout(500)
  await phone.screenshot({ path: join(outDir, '13-companion-settings-general-dark.png') })

  if (issues.length > 0) {
    console.log('ISSUES:', JSON.stringify(issues, null, 2))
  } else {
    console.log('ALL_CHECKS_PASSED')
  }
  console.log('Settings/Nav screenshots written to', outDir)
} finally {
  await app.close().catch(() => {})
  server.close()
  rmSync(userData, { recursive: true, force: true })
}
