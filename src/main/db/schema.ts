import { sqliteTable, text, integer, blob, index, primaryKey } from 'drizzle-orm/sqlite-core'

/** All timestamps are UTC ISO-8601 strings; calendar dates are YYYY-MM-DD; booleans are 0/1 ints. */

export const people = sqliteTable('people', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  role: text('role', { enum: ['parent', 'child'] }).notNull().default('child'),
  avatarPath: text('avatar_path'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at')
})

export const googleAccounts = sqliteTable('google_accounts', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  refreshTokenEnc: blob('refresh_token_enc', { mode: 'buffer' }),
  scopes: text('scopes'),
  connectedAt: text('connected_at'),
  lastRefreshError: text('last_refresh_error')
})

export const caldavAccounts = sqliteTable('caldav_accounts', {
  id: text('id').primaryKey(),
  serverUrl: text('server_url').notNull().default('https://caldav.icloud.com/'),
  username: text('username').notNull(),
  passwordEnc: blob('password_enc', { mode: 'buffer' }),
  connectedAt: text('connected_at'),
  lastError: text('last_error')
})

export const calendars = sqliteTable('calendars', {
  id: text('id').primaryKey(),
  provider: text('provider', { enum: ['local', 'google', 'ics', 'caldav'] }).notNull().default('local'),
  googleAccountId: text('google_account_id').references(() => googleAccounts.id),
  googleCalendarId: text('google_calendar_id'),
  caldavAccountId: text('caldav_account_id').references(() => caldavAccounts.id),
  caldavUrl: text('caldav_url'),
  caldavCtag: text('caldav_ctag'),
  icsUrl: text('ics_url'),
  name: text('name').notNull(),
  color: text('color').notNull().default('#0091FF'),
  readOnly: integer('read_only', { mode: 'boolean' }).notNull().default(false),
  visible: integer('visible', { mode: 'boolean' }).notNull().default(true),
  syncToken: text('sync_token'),
  icsEtag: text('ics_etag'),
  icsLastModified: text('ics_last_modified'),
  lastSyncedAt: text('last_synced_at'),
  syncError: text('sync_error'),
  deletedAt: text('deleted_at')
})

export const events = sqliteTable(
  'events',
  {
    id: text('id').primaryKey(),
    calendarId: text('calendar_id').notNull().references(() => calendars.id),
    providerEventId: text('provider_event_id'),
    etag: text('etag'),
    icalUid: text('ical_uid'),
    title: text('title').notNull().default(''),
    description: text('description'),
    location: text('location'),
    startAt: text('start_at').notNull(),
    endAt: text('end_at').notNull(),
    tz: text('tz').notNull(),
    allDay: integer('all_day', { mode: 'boolean' }).notNull().default(false),
    rrule: text('rrule'),
    rdates: text('rdates'), // JSON string[]
    exdates: text('exdates'), // JSON string[]
    recurringEventId: text('recurring_event_id'),
    originalStartAt: text('original_start_at'),
    status: text('status', { enum: ['confirmed', 'cancelled'] }).notNull().default('confirmed'),
    dirty: integer('dirty', { mode: 'boolean' }).notNull().default(false),
    deletedAt: text('deleted_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    remoteUpdatedAt: text('remote_updated_at')
  },
  (t) => [
    index('idx_events_calendar_start').on(t.calendarId, t.startAt),
    index('idx_events_provider').on(t.providerEventId),
    index('idx_events_master').on(t.recurringEventId)
  ]
)

export const eventPeople = sqliteTable(
  'event_people',
  {
    eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
    personId: text('person_id').notNull().references(() => people.id, { onDelete: 'cascade' })
  },
  (t) => [primaryKey({ columns: [t.eventId, t.personId] })]
)

export const syncOutbox = sqliteTable('sync_outbox', {
  id: text('id').primaryKey(),
  entity: text('entity').notNull().default('event'),
  entityId: text('entity_id').notNull(),
  op: text('op', { enum: ['create', 'update', 'delete'] }).notNull(),
  payload: text('payload').notNull(), // JSON snapshot
  baseEtag: text('base_etag'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: text('next_attempt_at'),
  lastError: text('last_error'),
  createdAt: text('created_at').notNull()
})

export const chores = sqliteTable('chores', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  icon: text('icon'),
  personId: text('person_id').references(() => people.id),
  starsValue: integer('stars_value').notNull().default(1),
  scheduleRrule: text('schedule_rrule'),
  dueDate: text('due_date'),
  routine: text('routine', { enum: ['morning', 'evening'] }),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at')
})

export const choreCompletions = sqliteTable(
  'chore_completions',
  {
    id: text('id').primaryKey(),
    choreId: text('chore_id').notNull().references(() => chores.id),
    personId: text('person_id').notNull().references(() => people.id),
    dueDate: text('due_date').notNull(),
    completedAt: text('completed_at').notNull(),
    starsAwarded: integer('stars_awarded').notNull().default(0)
  },
  (t) => [index('idx_completions_chore_date').on(t.choreId, t.dueDate)]
)

export const starLedger = sqliteTable('star_ledger', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => people.id),
  delta: integer('delta').notNull(),
  reason: text('reason', { enum: ['chore', 'redemption', 'manual_adjust'] }).notNull(),
  refId: text('ref_id'),
  createdAt: text('created_at').notNull()
})

export const rewards = sqliteTable('rewards', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  icon: text('icon'),
  costStars: integer('cost_stars').notNull(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  deletedAt: text('deleted_at')
})

export const rewardRedemptions = sqliteTable('reward_redemptions', {
  id: text('id').primaryKey(),
  rewardId: text('reward_id').notNull().references(() => rewards.id),
  personId: text('person_id').notNull().references(() => people.id),
  starsSpent: integer('stars_spent').notNull(),
  redeemedAt: text('redeemed_at').notNull(),
  status: text('status', { enum: ['pending', 'granted'] }).notNull().default('pending')
})

export const lists = sqliteTable('lists', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull().default('#0091FF'),
  kind: text('kind', { enum: ['grocery', 'todo', 'custom'] }).notNull().default('custom'),
  sortOrder: integer('sort_order').notNull().default(0),
  deletedAt: text('deleted_at')
})

export const listItems = sqliteTable('list_items', {
  id: text('id').primaryKey(),
  listId: text('list_id').notNull().references(() => lists.id),
  text: text('text').notNull(),
  checked: integer('checked', { mode: 'boolean' }).notNull().default(false),
  checkedAt: text('checked_at'),
  personId: text('person_id').references(() => people.id),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull()
})

export const recipes = sqliteTable('recipes', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  ingredients: text('ingredients'), // JSON string[]
  instructions: text('instructions'),
  imagePath: text('image_path'),
  tags: text('tags'), // JSON string[]
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at')
})

export const mealSlots = sqliteTable(
  'meal_slots',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    slot: text('slot', { enum: ['breakfast', 'lunch', 'dinner', 'snack'] }).notNull(),
    recipeId: text('recipe_id').references(() => recipes.id),
    freeText: text('free_text')
  },
  (t) => [index('idx_meal_slots_date').on(t.date)]
)

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull() // JSON
})

export const scriptureTracks = sqliteTable('scripture_tracks', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  personId: text('person_id').references(() => people.id, { onDelete: 'set null' }),
  color: text('color').notNull().default('#12A594'),
  sortOrder: integer('sort_order').notNull().default(0),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull()
})

export const scriptureLogs = sqliteTable(
  'scripture_logs',
  {
    trackId: text('track_id')
      .notNull()
      .references(() => scriptureTracks.id, { onDelete: 'cascade' }),
    dateIso: text('date_iso').notNull(),
    completedAt: text('completed_at').notNull()
  },
  (t) => [primaryKey({ columns: [t.trackId, t.dateIso] }), index('idx_scripture_logs_date').on(t.dateIso)]
)

export const templeGoalCache = sqliteTable('temple_goal_cache', {
  month: text('month').primaryKey(),
  optedIn: integer('opted_in', { mode: 'boolean' }).notNull().default(false),
  myTarget: integer('my_target'),
  myCompleted: integer('my_completed').notNull().default(0),
  lastMonthTarget: integer('last_month_target'),
  pooledTarget: integer('pooled_target'),
  pooledCompleted: integer('pooled_completed'),
  syncedAt: text('synced_at').notNull()
})

export const gratitudeLeaves = sqliteTable(
  'gratitude_leaves',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id').notNull().default('local'),
    year: integer('year').notNull(),
    authorMemberId: text('author_member_id'),
    authorName: text('author_name').notNull(),
    authorColor: text('author_color').notNull(),
    kind: text('kind', { enum: ['text', 'drawing', 'voice'] }).notNull(),
    textBody: text('text_body'),
    caption: text('caption'),
    mediaFile: text('media_file'),
    mediaMime: text('media_mime'),
    durationMs: integer('duration_ms'),
    createdAt: text('created_at').notNull(),
    deletedAt: text('deleted_at'),
    syncStatus: text('sync_status', { enum: ['pending', 'synced', 'pending_delete', 'remote'] })
      .notNull()
      .default('pending')
  },
  (t) => [index('idx_gratitude_leaves_hh_year').on(t.householdId, t.year)]
)

export const gratitudeRemoteHouseholds = sqliteTable('gratitude_remote_households', {
  householdId: text('household_id').primaryKey(),
  displayName: text('display_name').notNull(),
  isSelf: integer('is_self', { mode: 'boolean' }).notNull().default(false),
  leafCount: integer('leaf_count').notNull().default(0),
  syncedAt: text('synced_at').notNull()
})

export const bargainPosts = sqliteTable(
  'bargain_posts',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id').notNull().default('local'),
    householdName: text('household_name').notNull().default('Our Family'),
    isMine: integer('is_mine', { mode: 'boolean' }).notNull().default(true),
    mode: text('mode', { enum: ['structured', 'note'] }).notNull(),
    itemName: text('item_name'),
    store: text('store'),
    price: text('price'),
    couponCode: text('coupon_code'),
    notes: text('notes'),
    bodyText: text('body_text'),
    photoFile: text('photo_file'),
    photoMime: text('photo_mime'),
    hasPhoto: integer('has_photo', { mode: 'boolean' }).notNull().default(false),
    isOngoing: integer('is_ongoing', { mode: 'boolean' }).notNull().default(false),
    expiresAt: text('expires_at'),
    endedAt: text('ended_at'),
    endedByName: text('ended_by_name'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncStatus: text('sync_status', {
      enum: ['pending', 'synced', 'pending_update', 'pending_end', 'pending_delete', 'remote']
    })
      .notNull()
      .default('pending')
  },
  (t) => [index('idx_bargain_posts_created').on(t.createdAt)]
)
