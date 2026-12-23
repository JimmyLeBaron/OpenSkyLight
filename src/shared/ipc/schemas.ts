import { z } from 'zod'
import { EXTENSION_ID_RE, EXTENSION_TILE_RE, EXTENSION_VIEW_RE } from '../extensions'

const isoInstant = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'invalid ISO datetime')
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid ISO date')
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'invalid color')
const id = z.string().min(1)

export const personCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  color: hexColor,
  role: z.enum(['parent', 'child'])
})

export const personUpdateSchema = z.object({
  id,
  name: z.string().trim().min(1).max(60).optional(),
  color: hexColor.optional(),
  role: z.enum(['parent', 'child']).optional(),
  sortOrder: z.number().int().optional()
})

export const calendarCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: hexColor
})

export const calendarUpdateSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80).optional(),
  color: hexColor.optional(),
  visible: z.boolean().optional()
})

export const recurrenceSchema = z.object({
  freq: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
  interval: z.number().int().min(1).max(99).optional(),
  byWeekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  untilDate: isoDate.optional(),
  count: z.number().int().min(1).max(999).optional()
})

export const eventCreateSchema = z.object({
  calendarId: id,
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullish(),
  location: z.string().max(300).nullish(),
  start: isoInstant,
  end: isoInstant,
  tz: z.string().min(1),
  allDay: z.boolean(),
  personIds: z.array(id).max(20),
  recurrence: recurrenceSchema.nullish()
})

export const eventPatchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  location: z.string().max(300).nullable().optional(),
  start: isoInstant.optional(),
  end: isoInstant.optional(),
  tz: z.string().min(1).optional(),
  allDay: z.boolean().optional(),
  personIds: z.array(id).max(20).optional(),
  recurrence: recurrenceSchema.nullable().optional()
})

export const eventUpdateSchema = z.object({
  id,
  scope: z.enum(['this', 'following', 'all']),
  occurrenceStart: isoInstant.optional(),
  changes: eventPatchSchema
})

export const eventDeleteSchema = z.object({
  id,
  scope: z.enum(['this', 'following', 'all']),
  occurrenceStart: isoInstant.optional()
})

export const occurrenceQuerySchema = z.object({
  start: isoInstant,
  end: isoInstant
})

const builtinTileTypeSchema = z.enum([
  'todayEvents',
  'weekAgenda',
  'weather',
  'choresProgress',
  'starBalances',
  'list',
  'meals',
  'clock',
  'photo',
  'news',
  'camera',
  'birdnet',
  'timer',
  'templeGoal',
  'scriptureStudy',
  'gratitudeTree',
  'bargainFinds',
  'navShortcut'
])

const homeTileSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.union([builtinTileTypeSchema, z.string().regex(EXTENSION_TILE_RE)]),
  x: z.number().int().min(0).max(11),
  y: z.number().int().min(0).max(5),
  w: z.number().int().min(1).max(12),
  h: z.number().int().min(1).max(6),
  // value bounds must be >= what sanitizeLayout keeps (1..200), or a renderable
  // layout could be unsaveable
  config: z
    .object({
      listId: z.string().min(1).max(200).optional(),
      feedId: z.string().min(1).max(200).optional(),
      cameraId: z.string().min(1).max(200).optional(),
      birdnetUrl: z.string().min(1).max(200).optional(),
      target: z.enum(['calendar', 'chores', 'lists', 'goals', 'gratitude', 'bargains', 'recipes', 'settings']).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
    })
    .optional()
})

export const rssFeedSchema = z.object({ feedId: z.string().min(1).max(40) })

export const birdnetUrlSchema = z.object({
  url: z
    .string()
    .trim()
    .max(500)
    .regex(/^https?:\/\/.+/i, 'Must be an http:// or https:// URL')
})

export const cameraAddSchema = z.object({
  name: z.string().trim().min(1).max(60),
  url: z
    .string()
    .trim()
    .max(500)
    .regex(/^rtsps?:\/\/.+/i, 'Must be an rtsp:// or rtsps:// URL')
})

export const cameraIdSchema = z.object({ cameraId: id })
export const cameraSessionSchema = z.object({ sessionId: id })

export const settingsPatchSchema = z.object({
  patch: z
    .object({
      weekStartsOn: z.union([z.literal(0), z.literal(1)]).optional(),
      defaultView: z
        .enum(['home', 'day', 'week', 'month', 'agenda', 'chores', 'lists', 'goals', 'gratitude', 'bargains', 'recipes'])
        .optional(),
      homeLayout: z.array(homeTileSchema).max(24).optional(),
      timeFormat: z.enum(['12h', '24h']).optional(),
      temperatureUnit: z.enum(['f', 'c']).optional(),
      theme: z.enum(['light', 'dark', 'auto']).optional(),
      textScale: z.number().min(0.85).max(1.35).optional(),
      weather: z.object({ lat: z.number(), lon: z.number(), label: z.string() }).nullable().optional(),
      sleep: z.object({ enabled: z.boolean(), start: z.string(), end: z.string() }).optional(),
      screensaver: z.object({ folder: z.string().nullable(), idleMinutes: z.number().int().min(1).max(120) }).optional(),
      launchOnStartup: z.boolean().optional(),
      companion: z.object({ enabled: z.boolean(), port: z.number().int().min(1024).max(65535) }).optional(),
      recipesMode: z.enum(['paprika', 'mealie']).optional(),
      mealieUrl: z.string().trim().url().max(500).optional(),
      gratitude: z.object({ shareWithFamily: z.boolean(), pinGateAdd: z.boolean() }).optional(),
      visibleTabs: z
        .object({
          chores: z.boolean(),
          lists: z.boolean(),
          goals: z.boolean(),
          gratitude: z.boolean(),
          bargains: z.boolean(),
          recipes: z.boolean()
        })
        .optional(),
      extensionNavTabs: z.record(z.string().regex(EXTENSION_VIEW_RE), z.boolean()).optional(),
      navLayout: z.enum(['horizontal', 'vertical']).optional(),
      homeBackground: z
        .discriminatedUnion('kind', [
          z.object({ kind: z.literal('default') }),
          z.object({ kind: z.literal('solid'), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) }),
          z.object({ kind: z.literal('gradient'), presetId: z.string().min(1).max(60) }),
          z.object({ kind: z.literal('photo') })
        ])
        .optional()
    })
    .strict()
})

export const idSchema = z.object({ id })
export const homeBgUploadSchema = z.object({
  dataUrl: z.string().min(20).max(16_000_000)
})
export const voidSchema = z.void().or(z.undefined()).or(z.null())

export const googleCredentialsSchema = z.object({
  clientId: z.string().trim().min(10),
  clientSecret: z.string().trim().min(5)
})

export const googlePhoneFinishSchema = z.object({
  redirectUrl: z.string().trim().min(10).max(4000)
})

export const accountIdSchema = z.object({ accountId: id })

export const googleCalendarSelectSchema = z.object({
  accountId: id,
  googleCalendarId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  color: hexColor,
  readOnly: z.boolean(),
  selected: z.boolean()
})

export const icsAddSchema = z.object({
  url: z.string().trim().url().max(2000),
  name: z.string().trim().min(1).max(80),
  color: hexColor
})

export const themeSetSchema = z.object({ dark: z.boolean() })

export const brightnessSetSchema = z.object({
  value: z.number().int().min(0).max(100)
})

export const mealieTokenSchema = z.object({
  token: z.string().trim().max(1000).nullable()
})

export const paprikaConnectSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(200)
})

export const caldavConnectSchema = z.object({
  serverUrl: z.string().trim().url().max(500).optional(),
  username: z.string().trim().min(1).max(200),
  password: z.string().trim().min(1).max(200)
})

export const caldavCalendarSelectSchema = z.object({
  accountId: id,
  caldavUrl: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  color: hexColor,
  readOnly: z.boolean(),
  selected: z.boolean()
})

const routine = z.enum(['morning', 'evening']).nullable()

export const choreCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  personId: id,
  starsValue: z.number().int().min(0).max(99),
  recurrence: recurrenceSchema.nullish(),
  anchorDate: isoDate.optional(),
  routine: routine.optional()
})

export const choreUpdateSchema = z.object({
  id,
  title: z.string().trim().min(1).max(120).optional(),
  personId: id.optional(),
  starsValue: z.number().int().min(0).max(99).optional(),
  recurrence: recurrenceSchema.nullable().optional(),
  anchorDate: isoDate.optional(),
  routine: routine.optional(),
  active: z.boolean().optional()
})

export const choreDaySchema = z.object({ date: isoDate })
export const choreCheckSchema = z.object({ choreId: id, date: isoDate })

export const rewardCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  costStars: z.number().int().min(1).max(9999)
})

export const rewardUpdateSchema = z.object({
  id,
  title: z.string().trim().min(1).max(120).optional(),
  costStars: z.number().int().min(1).max(9999).optional(),
  active: z.boolean().optional()
})

export const redeemSchema = z.object({ rewardId: id, personId: id })
export const grantSchema = z.object({ redemptionId: id })

export const listCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: hexColor,
  kind: z.enum(['grocery', 'todo', 'custom'])
})

export const listUpdateSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80).optional(),
  color: hexColor.optional()
})

export const listItemAddSchema = z.object({ listId: id, text: z.string().trim().min(1).max(300) })
export const listIdSchema = z.object({ listId: id })

export const mealsRangeSchema = z.object({ start: isoDate, end: isoDate })
export const mealSetSchema = z.object({
  date: isoDate,
  slot: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
  text: z.string().trim().max(200).nullable()
})

export const citySearchSchema = z.object({ query: z.string().trim().min(2).max(80) })

export const pinVerifySchema = z.object({ pin: z.string().regex(/^\d{4,8}$/) })

export const pinSetSchema = z.object({ pin: z.string().regex(/^\d{4,8}$/).nullable() })

const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'invalid month (expected YYYY-MM)')

export const familyHubJoinSchema = z.object({
  serverUrl: z
    .string()
    .trim()
    .url()
    .max(500)
    .regex(/^https?:\/\/.+/i, 'Must be an http:// or https:// URL'),
  inviteCode: z.string().trim().min(1).max(100),
  displayName: z.string().trim().min(1).max(80)
})

export const familyHubDisplayNameSchema = z.object({
  displayName: z.string().trim().min(1).max(80)
})

export const templeMonthSchema = z.object({ month: yearMonth })

export const templeGoalSetSchema = z.object({
  month: yearMonth,
  targetCount: z.number().int().min(1).max(200)
})

export const templeAdjustSchema = z.object({
  month: yearMonth,
  delta: z.union([z.literal(1), z.literal(-1)])
})

export const scriptureMonthSchema = z.object({ month: yearMonth })

export const scriptureTrackCreateSchema = z.object({
  label: z.string().trim().min(1).max(80),
  personId: id.nullable().optional(),
  color: hexColor.optional()
})

export const scriptureTrackUpdateSchema = z.object({
  id,
  label: z.string().trim().min(1).max(80).optional(),
  color: hexColor.optional(),
  active: z.boolean().optional(),
  sortOrder: z.number().int().optional()
})

export const scriptureLogToggleSchema = z.object({
  trackId: id,
  date: isoDate
})

const gratitudeYear = z.number().int().min(2000).max(2100)

export const gratitudeHouseholdsSchema = z.object({ year: gratitudeYear })

export const gratitudeTreeSchema = z.object({
  householdId: z.string().min(1).max(80).nullish(),
  year: gratitudeYear
})

export const gratitudeCreateSchema = z.object({
  year: gratitudeYear,
  authorMemberId: id.nullish(),
  authorName: z.string().trim().min(1).max(80),
  authorColor: hexColor,
  kind: z.enum(['text', 'drawing', 'voice']),
  textBody: z.string().max(1000).nullish(),
  caption: z.string().max(300).nullish(),
  mediaDataUrl: z.string().max(2_200_000).nullish(),
  durationMs: z.number().int().min(0).max(31_000).nullish()
})

export const gratitudeMediaSchema = z.object({ leafId: id })

export const bargainCreateSchema = z.object({
  mode: z.enum(['structured', 'note']),
  itemName: z.string().max(160).nullish(),
  store: z.string().max(100).nullish(),
  price: z.string().max(60).nullish(),
  couponCode: z.string().max(80).nullish(),
  notes: z.string().max(1000).nullish(),
  bodyText: z.string().max(1500).nullish(),
  isOngoing: z.boolean().optional(),
  expiresAt: z.string().max(64).nullish(),
  photoDataUrl: z.string().max(2_200_000).nullish()
})

export const bargainUpdateSchema = z.object({
  id,
  mode: z.enum(['structured', 'note']).optional(),
  itemName: z.string().max(160).nullish(),
  store: z.string().max(100).nullish(),
  price: z.string().max(60).nullish(),
  couponCode: z.string().max(80).nullish(),
  notes: z.string().max(1000).nullish(),
  bodyText: z.string().max(1500).nullish(),
  isOngoing: z.boolean().optional(),
  expiresAt: z.string().max(64).nullish(),
  photoDataUrl: z.string().max(2_200_000).nullish(),
  removePhoto: z.boolean().optional()
})

export const bargainPhotoSchema = z.object({ postId: id })

export const screensaverPhotoNameSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(200)
    .refine((n) => !n.includes('/') && !n.includes('\\') && !n.includes('..'), 'Invalid filename')
})

export const screensaverUploadSchema = z.object({
  dataUrl: z.string().min(20).max(16_500_000),
  filename: z.string().max(160).optional()
})

const extensionId = z.string().regex(EXTENSION_ID_RE, 'Invalid extension id')

export const extensionIdSchema = z.object({ id: extensionId })

export const extensionInstallGitHubSchema = z.object({
  repo: z.string().trim().min(3).max(200)
})

export const extensionInstallLocalSchema = z.object({
  dirPath: z.string().trim().min(1).max(500)
})

export const extensionSetEnabledSchema = z.object({
  id: extensionId,
  enabled: z.boolean()
})

export const extensionUninstallSchema = z.object({
  id: extensionId,
  purgeData: z.boolean().optional()
})

export const extensionSetSettingsSchema = z.object({
  id: extensionId,
  patch: z.record(z.unknown())
})

export const extensionInvokeSchema = z.object({
  extensionId,
  method: z.string().trim().min(1).max(80),
  payload: z.unknown().optional()
})
