import type DatabaseType from 'better-sqlite3'

/**
 * Hand-rolled migrations driven by PRAGMA user_version so the SQL ships inside the
 * bundled main process (no migration folder to package). Append new entries only —
 * never edit an existing one once released.
 */
const MIGRATIONS: string[] = [
  // 001 — initial schema
  `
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

  CREATE TABLE google_accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    refresh_token_enc BLOB,
    scopes TEXT,
    connected_at TEXT,
    last_refresh_error TEXT
  );

  CREATE TABLE calendars (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL DEFAULT 'local',
    google_account_id TEXT REFERENCES google_accounts(id),
    google_calendar_id TEXT,
    ics_url TEXT,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#0091FF',
    read_only INTEGER NOT NULL DEFAULT 0,
    visible INTEGER NOT NULL DEFAULT 1,
    sync_token TEXT,
    ics_etag TEXT,
    ics_last_modified TEXT,
    last_synced_at TEXT,
    sync_error TEXT,
    deleted_at TEXT
  );

  CREATE TABLE events (
    id TEXT PRIMARY KEY,
    calendar_id TEXT NOT NULL REFERENCES calendars(id),
    provider_event_id TEXT,
    etag TEXT,
    ical_uid TEXT,
    title TEXT NOT NULL DEFAULT '',
    description TEXT,
    location TEXT,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    tz TEXT NOT NULL,
    all_day INTEGER NOT NULL DEFAULT 0,
    rrule TEXT,
    rdates TEXT,
    exdates TEXT,
    recurring_event_id TEXT,
    original_start_at TEXT,
    status TEXT NOT NULL DEFAULT 'confirmed',
    dirty INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    remote_updated_at TEXT
  );
  CREATE INDEX idx_events_calendar_start ON events(calendar_id, start_at);
  CREATE INDEX idx_events_provider ON events(provider_event_id);
  CREATE INDEX idx_events_master ON events(recurring_event_id);

  CREATE TABLE event_people (
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    PRIMARY KEY (event_id, person_id)
  );

  CREATE TABLE sync_outbox (
    id TEXT PRIMARY KEY,
    entity TEXT NOT NULL DEFAULT 'event',
    entity_id TEXT NOT NULL,
    op TEXT NOT NULL,
    payload TEXT NOT NULL,
    base_etag TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL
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
  CREATE INDEX idx_completions_chore_date ON chore_completions(chore_id, due_date);

  CREATE TABLE star_ledger (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id),
    delta INTEGER NOT NULL,
    reason TEXT NOT NULL,
    ref_id TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE rewards (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    icon TEXT,
    cost_stars INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT
  );

  CREATE TABLE reward_redemptions (
    id TEXT PRIMARY KEY,
    reward_id TEXT NOT NULL REFERENCES rewards(id),
    person_id TEXT NOT NULL REFERENCES people(id),
    stars_spent INTEGER NOT NULL,
    redeemed_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
  );

  CREATE TABLE lists (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#0091FF',
    kind TEXT NOT NULL DEFAULT 'custom',
    sort_order INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT
  );

  CREATE TABLE list_items (
    id TEXT PRIMARY KEY,
    list_id TEXT NOT NULL REFERENCES lists(id),
    text TEXT NOT NULL,
    checked INTEGER NOT NULL DEFAULT 0,
    checked_at TEXT,
    person_id TEXT REFERENCES people(id),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE recipes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    ingredients TEXT,
    instructions TEXT,
    image_path TEXT,
    tags TEXT,
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE meal_slots (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    slot TEXT NOT NULL,
    recipe_id TEXT REFERENCES recipes(id),
    free_text TEXT,
    UNIQUE (date, slot)
  );
  CREATE INDEX idx_meal_slots_date ON meal_slots(date);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // 002 — CalDAV accounts and calendar columns (two-way Apple iCloud / CalDAV)
  `
  CREATE TABLE caldav_accounts (
    id TEXT PRIMARY KEY,
    server_url TEXT NOT NULL DEFAULT 'https://caldav.icloud.com/',
    username TEXT NOT NULL,
    password_enc BLOB,
    connected_at TEXT,
    last_error TEXT
  );
  ALTER TABLE calendars ADD COLUMN caldav_account_id TEXT REFERENCES caldav_accounts(id);
  ALTER TABLE calendars ADD COLUMN caldav_url TEXT;
  ALTER TABLE calendars ADD COLUMN caldav_ctag TEXT;
  `,
  // 003 — Family Goals (local Scripture Study tracks/logs + Temple Attendance cache)
  `
  CREATE TABLE scripture_tracks (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
    color TEXT NOT NULL DEFAULT '#12A594',
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE scripture_logs (
    track_id TEXT NOT NULL REFERENCES scripture_tracks(id) ON DELETE CASCADE,
    date_iso TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    PRIMARY KEY (track_id, date_iso)
  );
  CREATE INDEX idx_scripture_logs_date ON scripture_logs(date_iso);

  CREATE TABLE temple_goal_cache (
    month TEXT PRIMARY KEY,
    opted_in INTEGER NOT NULL DEFAULT 0,
    my_target INTEGER,
    my_completed INTEGER NOT NULL DEFAULT 0,
    last_month_target INTEGER,
    pooled_target INTEGER,
    pooled_completed INTEGER,
    synced_at TEXT NOT NULL
  );
  `,
  // 004 — Family Gratitude Tree (local leaves + remote sibling cache)
  `
  CREATE TABLE gratitude_leaves (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL DEFAULT 'local',
    year INTEGER NOT NULL,
    author_member_id TEXT,
    author_name TEXT NOT NULL,
    author_color TEXT NOT NULL,
    kind TEXT NOT NULL,
    text_body TEXT,
    caption TEXT,
    media_file TEXT,
    media_mime TEXT,
    duration_ms INTEGER,
    created_at TEXT NOT NULL,
    deleted_at TEXT,
    sync_status TEXT NOT NULL DEFAULT 'pending'
  );
  CREATE INDEX idx_gratitude_leaves_hh_year ON gratitude_leaves(household_id, year);

  CREATE TABLE gratitude_remote_households (
    household_id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    is_self INTEGER NOT NULL DEFAULT 0,
    leaf_count INTEGER NOT NULL DEFAULT 0,
    synced_at TEXT NOT NULL
  );
  `,
  // 005 — Shared Grocery Store Bargain Finds cache & offline queue
  `
  CREATE TABLE bargain_posts (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL DEFAULT 'local',
    household_name TEXT NOT NULL DEFAULT 'Our Family',
    is_mine INTEGER NOT NULL DEFAULT 1,
    mode TEXT NOT NULL,
    item_name TEXT,
    store TEXT,
    price TEXT,
    coupon_code TEXT,
    notes TEXT,
    body_text TEXT,
    photo_file TEXT,
    photo_mime TEXT,
    has_photo INTEGER NOT NULL DEFAULT 0,
    is_ongoing INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    ended_at TEXT,
    ended_by_name TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    sync_status TEXT NOT NULL DEFAULT 'pending'
  );
  CREATE INDEX idx_bargain_posts_created ON bargain_posts(created_at);
  `,
  // 006 — Multi-assignee shared chores (chore_people join table + per-person completion uniqueness)
  `
  CREATE TABLE chore_people (
    chore_id TEXT NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    PRIMARY KEY (chore_id, person_id)
  );
  CREATE INDEX idx_chore_people_person ON chore_people(person_id);

  INSERT OR IGNORE INTO chore_people (chore_id, person_id)
    SELECT id, person_id FROM chores WHERE person_id IS NOT NULL;

  CREATE TABLE chore_completions_new (
    id TEXT PRIMARY KEY,
    chore_id TEXT NOT NULL REFERENCES chores(id),
    person_id TEXT NOT NULL REFERENCES people(id),
    due_date TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    stars_awarded INTEGER NOT NULL DEFAULT 0,
    UNIQUE (chore_id, person_id, due_date)
  );
  INSERT INTO chore_completions_new (id, chore_id, person_id, due_date, completed_at, stars_awarded)
    SELECT id, chore_id, person_id, due_date, completed_at, stars_awarded FROM chore_completions;
  DROP TABLE chore_completions;
  ALTER TABLE chore_completions_new RENAME TO chore_completions;
  CREATE INDEX idx_completions_chore_person_date ON chore_completions(chore_id, person_id, due_date);
  CREATE INDEX idx_completions_date ON chore_completions(due_date);
  `,
  // 007 — Universal customizable Goals (streak, periodic, numeric, milestones)
  `
  CREATE TABLE goals (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    tracking_kind TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#12A594',
    period_kind TEXT,
    target_value REAL,
    current_value REAL NOT NULL DEFAULT 0,
    unit TEXT,
    step_value REAL NOT NULL DEFAULT 1,
    target_date TEXT,
    pinned INTEGER NOT NULL DEFAULT 1,
    completed_at TEXT,
    archived_at TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE goal_people (
    goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    PRIMARY KEY (goal_id, person_id)
  );
  CREATE INDEX idx_goal_people_person ON goal_people(person_id);

  CREATE TABLE goal_streak_logs (
    goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    date_iso TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    PRIMARY KEY (goal_id, date_iso)
  );
  CREATE INDEX idx_goal_streak_logs_date ON goal_streak_logs(date_iso);

  CREATE TABLE goal_period_logs (
    goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    period_key TEXT NOT NULL,
    completed_count INTEGER NOT NULL DEFAULT 0,
    target_count INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (goal_id, period_key)
  );

  CREATE TABLE goal_milestones (
    id TEXT PRIMARY KEY,
    goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    completed INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_goal_milestones_goal ON goal_milestones(goal_id);
  `,
  // 008 — Mealie Dinner Manager completion & reschedule tracking
  `
  CREATE TABLE mealie_dinner_completions (
    id TEXT PRIMARY KEY,
    meal_plan_id INTEGER NOT NULL,
    plan_date TEXT NOT NULL,
    recipe_id TEXT,
    recipe_name TEXT NOT NULL,
    servings TEXT,
    completed_at TEXT NOT NULL,
    UNIQUE (meal_plan_id, plan_date)
  );
  CREATE INDEX idx_mealie_completions_date ON mealie_dinner_completions(plan_date);
  CREATE INDEX idx_mealie_completions_at ON mealie_dinner_completions(completed_at);

  CREATE TABLE mealie_dinner_reschedules (
    id TEXT PRIMARY KEY,
    meal_plan_id INTEGER NOT NULL,
    recipe_id TEXT,
    recipe_name TEXT NOT NULL,
    original_date TEXT NOT NULL,
    new_date TEXT NOT NULL,
    rescheduled_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'success',
    error_message TEXT
  );
  CREATE INDEX idx_mealie_reschedules_at ON mealie_dinner_reschedules(rescheduled_at);
  `
]

export function runMigrations(sqlite: DatabaseType.Database): void {
  const current = sqlite.pragma('user_version', { simple: true }) as number
  for (let v = current; v < MIGRATIONS.length; v++) {
    sqlite.transaction(() => {
      sqlite.exec(MIGRATIONS[v])
      sqlite.pragma(`user_version = ${v + 1}`)
    })()
  }
}
