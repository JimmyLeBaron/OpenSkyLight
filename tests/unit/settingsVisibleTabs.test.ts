import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { openDatabase } from '../../src/main/db/client'
import { settings as settingsTable } from '../../src/main/db/schema'
import { createSettingsService } from '../../src/main/services/settingsService'
import { DEFAULT_SETTINGS } from '../../src/shared/types'

const cleanups: (() => void)[] = []

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'osl-nav-tabs-'))
  const { db, sqlite } = openDatabase(join(dir, 'test.db'))
  const settings = createSettingsService(db)
  cleanups.push(() => {
    sqlite.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { db, settings }
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
})

describe('visibleTabs settings', () => {
  it('enables all optional top-bar tabs by default', () => {
    const { settings } = setup()
    expect(DEFAULT_SETTINGS.visibleTabs).toEqual({
      chores: true,
      lists: true,
      goals: true,
      gratitude: true,
      bargains: true,
      recipes: true
    })
    expect(settings.getAll().visibleTabs).toEqual(DEFAULT_SETTINGS.visibleTabs)
  })

  it('persists toggled visibleTabs values', () => {
    const { settings } = setup()
    const next = {
      ...DEFAULT_SETTINGS.visibleTabs,
      lists: false,
      gratitude: false
    }
    const updated = settings.set({ visibleTabs: next })
    expect(updated.visibleTabs).toEqual(next)
    expect(settings.getAll().visibleTabs).toEqual(next)
  })

  it('defaults missing keys in stored partial visibleTabs to true', () => {
    const { db, settings } = setup()
    db.insert(settingsTable)
      .values({ key: 'visibleTabs', value: JSON.stringify({ lists: false }) })
      .run()

    const loaded = settings.getAll().visibleTabs
    expect(loaded).toEqual({
      chores: true,
      lists: false,
      goals: true,
      gratitude: true,
      bargains: true,
      recipes: true
    })

    // verify corrupt JSON also falls back safely to defaults
    db.update(settingsTable)
      .set({ value: '{not-valid-json' })
      .where(eq(settingsTable.key, 'visibleTabs'))
      .run()
    expect(settings.getAll().visibleTabs).toEqual(DEFAULT_SETTINGS.visibleTabs)
  })
})
