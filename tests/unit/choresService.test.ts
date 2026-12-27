import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import { createChoresService, type ChoresService } from '../../src/main/services/choresService'
import { createRewardsService, type RewardsService } from '../../src/main/services/rewardsService'

const CHI = 'America/Chicago'

describe('chores + rewards', () => {
  let handle: DbHandle
  let chores: ChoresService
  let rewards: RewardsService

  beforeEach(() => {
    handle = openDatabase(':memory:')
    chores = createChoresService(handle.db, () => CHI)
    rewards = createRewardsService(handle.db, chores)
    handle.sqlite
      .prepare(
        "INSERT INTO people (id, name, color, role, sort_order, created_at) VALUES ('kid1','Emma','#46A758','child',0,'2026-01-01T00:00:00Z')"
      )
      .run()
  })

  it('daily chores are due every day from their anchor', () => {
    chores.create({ title: 'Make bed', personId: 'kid1', starsValue: 2, recurrence: { freq: 'daily' }, anchorDate: '2026-06-08' })
    expect(chores.getDay('2026-06-07')).toHaveLength(0) // before anchor
    expect(chores.getDay('2026-06-08')).toHaveLength(1)
    expect(chores.getDay('2026-06-20')).toHaveLength(1)
  })

  it('weekly chores are due only on their weekdays', () => {
    // 2026-06-08 is a Monday; byWeekdays 0=Mon, 4=Fri
    chores.create({
      title: 'Trash out',
      personId: 'kid1',
      starsValue: 5,
      recurrence: { freq: 'weekly', byWeekdays: [0, 4] },
      anchorDate: '2026-06-08'
    })
    expect(chores.getDay('2026-06-08')).toHaveLength(1) // Mon
    expect(chores.getDay('2026-06-09')).toHaveLength(0) // Tue
    expect(chores.getDay('2026-06-12')).toHaveLength(1) // Fri
    expect(chores.getDay('2026-06-15')).toHaveLength(1) // next Mon
  })

  it('one-time chores appear only on the anchor date', () => {
    chores.create({ title: 'Clean garage', personId: 'kid1', starsValue: 10, recurrence: null, anchorDate: '2026-06-10' })
    expect(chores.getDay('2026-06-10')).toHaveLength(1)
    expect(chores.getDay('2026-06-11')).toHaveLength(0)
  })

  it('completing awards stars exactly once and uncompleting reverses', () => {
    const chore = chores.create({
      title: 'Dishes',
      personId: 'kid1',
      starsValue: 3,
      recurrence: { freq: 'daily' },
      anchorDate: '2026-06-01' // fixed: getDay below uses fixed dates, so the anchor must not be "today"
    })
    expect(chores.complete(chore.id, '2026-06-10').balance).toBe(3)
    expect(chores.complete(chore.id, '2026-06-10').balance).toBe(3) // idempotent
    expect(chores.complete(chore.id, '2026-06-11').balance).toBe(6) // different day counts
    expect(chores.getDay('2026-06-10')[0].completed).toBe(true)
    expect(chores.uncomplete(chore.id, '2026-06-10').balance).toBe(3)
    expect(chores.getDay('2026-06-10')[0].completed).toBe(false)
  })

  it('balance equals the ledger sum across chores and redemptions', () => {
    const chore = chores.create({ title: 'Dishes', personId: 'kid1', starsValue: 10, recurrence: { freq: 'daily' } })
    chores.complete(chore.id, '2026-06-10')
    chores.complete(chore.id, '2026-06-11')
    const reward = rewards.create({ title: 'Ice cream', costStars: 15 })
    rewards.redeem(reward.id, 'kid1')
    expect(chores.balanceOf('kid1')).toBe(5)
  })

  it('refuses redemptions the balance cannot cover', () => {
    const reward = rewards.create({ title: 'Bike', costStars: 100 })
    expect(() => rewards.redeem(reward.id, 'kid1')).toThrow(/Not enough stars/)
    expect(chores.balanceOf('kid1')).toBe(0)
  })

  it('tracks pending redemptions until granted', () => {
    const chore = chores.create({ title: 'Dishes', personId: 'kid1', starsValue: 20, recurrence: { freq: 'daily' } })
    chores.complete(chore.id, '2026-06-10')
    const reward = rewards.create({ title: 'Ice cream', costStars: 15 })
    const redemption = rewards.redeem(reward.id, 'kid1')
    expect(rewards.pendingRedemptions()).toHaveLength(1)
    expect(rewards.pendingRedemptions()[0].rewardTitle).toBe('Ice cream')
    rewards.grant(redemption.id)
    expect(rewards.pendingRedemptions()).toHaveLength(0)
  })

  it('supports shared multi-person chores with independent completions and stars', () => {
    handle.sqlite
      .prepare(
        "INSERT INTO people (id, name, color, role, sort_order, created_at) VALUES ('kid2','Leo','#0091FF','child',1,'2026-01-01T00:00:00Z')"
      )
      .run()
    handle.sqlite
      .prepare(
        "INSERT INTO people (id, name, color, role, sort_order, created_at) VALUES ('kid3','Mia','#D6409F','child',2,'2026-01-01T00:00:00Z')"
      )
      .run()

    const shared = chores.create({
      title: 'Brush teeth',
      personIds: ['kid1', 'kid2'],
      starsValue: 2,
      recurrence: { freq: 'daily' },
      anchorDate: '2026-06-01'
    })
    expect(shared.personIds).toEqual(['kid1', 'kid2'])
    expect(shared.personId).toBe('kid1')
    expect(chores.list()[0].personIds).toEqual(['kid1', 'kid2'])

    const dayBefore = chores.getDay('2026-06-10')
    expect(dayBefore).toHaveLength(2)
    expect(dayBefore.map((c) => c.personId).sort()).toEqual(['kid1', 'kid2'])
    expect(dayBefore.every((c) => !c.completed)).toBe(true)

    // Completing kid1 only awards stars to kid1 and leaves kid2 unchecked
    expect(chores.complete(shared.id, '2026-06-10', 'kid1').balance).toBe(2)
    expect(chores.balanceOf('kid2')).toBe(0)
    const dayMid = chores.getDay('2026-06-10')
    expect(dayMid.find((c) => c.personId === 'kid1')?.completed).toBe(true)
    expect(dayMid.find((c) => c.personId === 'kid2')?.completed).toBe(false)

    // Both can complete the same shared chore on the same date
    expect(chores.complete(shared.id, '2026-06-10', 'kid2').balance).toBe(2)
    expect(chores.getDay('2026-06-10').every((c) => c.completed)).toBe(true)

    // Uncompleting kid1 reverses only kid1's stars and leaves kid2 complete
    expect(chores.uncomplete(shared.id, '2026-06-10', 'kid1').balance).toBe(0)
    expect(chores.balanceOf('kid2')).toBe(2)
    const dayAfterUndo = chores.getDay('2026-06-10')
    expect(dayAfterUndo.find((c) => c.personId === 'kid1')?.completed).toBe(false)
    expect(dayAfterUndo.find((c) => c.personId === 'kid2')?.completed).toBe(true)

    // Editing shared chore updates title/stars for all and cleanly changes assignees
    const updated = chores.update({
      id: shared.id,
      title: 'Brush teeth well',
      starsValue: 3,
      personIds: ['kid2', 'kid3']
    })
    expect(updated.personIds).toEqual(['kid2', 'kid3'])
    const dayAfterEdit = chores.getDay('2026-06-10')
    expect(dayAfterEdit.map((c) => c.personId).sort()).toEqual(['kid2', 'kid3'])
    expect(dayAfterEdit.every((c) => c.title === 'Brush teeth well' && c.starsValue === 3)).toBe(true)
    expect(dayAfterEdit.find((c) => c.personId === 'kid2')?.completed).toBe(true)
    expect(dayAfterEdit.find((c) => c.personId === 'kid3')?.completed).toBe(false)
  })

  it('migrates pre-006 single-person chores and completions cleanly', async () => {
    const Database = (await import('better-sqlite3')).default
    const { runMigrations } = await import('../../src/main/db/migrations')
    const { drizzle } = await import('drizzle-orm/better-sqlite3')
    const schema = await import('../../src/main/db/schema')

    const sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    // Simulate a pre-006 schema (user_version = 5)
    sqlite.exec(`
      CREATE TABLE people (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'child',
        avatar_path TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        deleted_at TEXT
      );
      CREATE TABLE chores (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        icon TEXT,
        person_id TEXT REFERENCES people(id),
        stars_value INTEGER NOT NULL DEFAULT 1,
        schedule_rrule TEXT,
        due_date TEXT,
        routine TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        deleted_at TEXT
      );
      CREATE TABLE chore_completions (
        id TEXT PRIMARY KEY,
        chore_id TEXT NOT NULL REFERENCES chores(id),
        person_id TEXT NOT NULL REFERENCES people(id),
        due_date TEXT NOT NULL,
        completed_at TEXT NOT NULL,
        stars_awarded INTEGER NOT NULL DEFAULT 0,
        UNIQUE (chore_id, due_date)
      );
      CREATE TABLE star_ledger (
        id TEXT PRIMARY KEY,
        person_id TEXT NOT NULL REFERENCES people(id),
        delta INTEGER NOT NULL,
        reason TEXT NOT NULL,
        ref_id TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO people VALUES ('p1','Alex','#46A758','child',NULL,0,'2026-01-01T00:00:00Z',NULL);
      INSERT INTO people VALUES ('p2','Sam','#0091FF','child',NULL,1,'2026-01-01T00:00:00Z',NULL);
      INSERT INTO chores VALUES ('c1','Tidy room',NULL,'p1',2,'FREQ=DAILY','2026-06-01',NULL,1,0,'2026-06-01T00:00:00Z',NULL);
      INSERT INTO chore_completions VALUES ('comp1','c1','p1','2026-06-05','2026-06-05T12:00:00Z',2);
      PRAGMA user_version = 5;
    `)

    runMigrations(sqlite)

    const backfilled = sqlite.prepare('SELECT chore_id, person_id FROM chore_people').all()
    expect(backfilled).toEqual([{ chore_id: 'c1', person_id: 'p1' }])

    const preserved = sqlite.prepare('SELECT id, chore_id, person_id, due_date FROM chore_completions').all()
    expect(preserved).toEqual([{ id: 'comp1', chore_id: 'c1', person_id: 'p1', due_date: '2026-06-05' }])

    // Now the upgraded DB allows a second person to complete the same chore on the same date
    const upgraded = createChoresService(drizzle(sqlite, { schema }), () => CHI)
    upgraded.update({ id: 'c1', personIds: ['p1', 'p2'] })
    expect(upgraded.complete('c1', '2026-06-05', 'p2').balance).toBe(2)
    sqlite.close()
  })
})
