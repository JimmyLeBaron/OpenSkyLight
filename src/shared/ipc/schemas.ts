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
  'timer',
  'navShortcut',
  'goalsOverview',
  'goalSpotlight',
  'mealieDinner'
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
      goalId: z.string().min(1).max(200).optional(),
      target: z.enum(['calendar', 'chores', 'goals', 'lists', 'recipes', 'settings']).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
    })
    .optional()
})

const homePageSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(32),
  tiles: z.array(homeTileSchema).max(24)
})

export const rssFeedSchema = z.object({ feedId: z.string().min(1).max(40) })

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
        .enum(['home', 'day', 'week', 'month', 'agenda', 'chores', 'goals', 'lists', 'recipes'])
        .optional(),
      homeLayout: z.array(homeTileSchema).max(24).optional(),
      homePages: z.array(homePageSchema).min(1).max(8).optional(),
      timeFormat: z.enum(['12h', '24h']).optional(),
      temperatureUnit: z.enum(['f', 'c']).optional(),
      theme: z.enum(['light', 'dark', 'auto']).optional(),
      textScale: z.number().min(0.85).max(1.35).optional(),
      autoBrightness: z
        .object({
          enabled: z.boolean(),
          curve: z
            .array(
              z.object({
                light: z.number().min(0).max(100),
                brightness: z.number().min(0).max(100)
              })
            )
            .max(12)
        })
        .optional(),
      weather: z.object({ lat: z.number(), lon: z.number(), label: z.string() }).nullable().optional(),
      sleep: z.object({ enabled: z.boolean(), start: z.string(), end: z.string() }).optional(),
      screensaver: z.object({ folder: z.string().nullable(), idleMinutes: z.number().int().min(1).max(120) }).optional(),
      launchOnStartup: z.boolean().optional(),
      companion: z.object({ enabled: z.boolean(), port: z.number().int().min(1024).max(65535) }).optional(),
      recipesMode: z.enum(['paprika', 'mealie']).optional(),
      mealieUrl: z.string().trim().url().max(500).optional(),
      visibleTabs: z
        .object({
          chores: z.boolean(),
          goals: z.boolean(),
          lists: z.boolean(),
          recipes: z.boolean()
        })
        .optional(),
      extensionNavTabs: z.record(z.string().regex(EXTENSION_VIEW_RE), z.boolean()).optional(),
      autoUpdateExtensions: z.boolean().optional(),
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
export const homeBgVariantSchema = z.enum(['light', 'dark'])
export const homeBgVariantInputSchema = z
  .object({
    variant: homeBgVariantSchema.optional()
  })
  .optional()
  .nullable()
export const homeBgUploadSchema = z.object({
  dataUrl: z.string().min(20).max(16_000_000),
  variant: homeBgVariantSchema.optional()
})
export const sttTranscribeSchema = z.object({
  wavBase64: z.string().min(44).max(8_000_000)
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

export const choreCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    personId: id.optional(),
    personIds: z.array(id).min(1).max(30).optional(),
    starsValue: z.number().int().min(0).max(99),
    recurrence: recurrenceSchema.nullish(),
    anchorDate: isoDate.optional(),
    routine: routine.optional()
  })
  .refine((v) => (v.personIds && v.personIds.length > 0) || Boolean(v.personId), {
    message: 'At least one family member is required'
  })

export const choreUpdateSchema = z.object({
  id,
  title: z.string().trim().min(1).max(120).optional(),
  personId: id.optional(),
  personIds: z.array(id).min(1).max(30).optional(),
  starsValue: z.number().int().min(0).max(99).optional(),
  recurrence: recurrenceSchema.nullable().optional(),
  anchorDate: isoDate.optional(),
  routine: routine.optional(),
  active: z.boolean().optional()
})

export const choreDaySchema = z.object({ date: isoDate })
export const choreCheckSchema = z.object({ choreId: id, personId: id.optional(), date: isoDate })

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

const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'invalid month')
const goalTrackingKind = z.enum(['streak', 'periodic', 'numeric', 'milestones'])
const goalPeriodKind = z.enum(['week', 'month'])

export const goalsListSchema = z
  .object({
    month: yearMonth.optional(),
    includeArchived: z.boolean().optional()
  })
  .optional()
  .nullable()

export const goalCreateSchema = z.object({
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().max(400).nullish(),
  trackingKind: goalTrackingKind,
  personIds: z.array(id).max(20).optional(),
  color: hexColor.optional(),
  periodKind: goalPeriodKind.nullish(),
  targetValue: z.number().finite().positive().max(1_000_000).nullish(),
  currentValue: z.number().finite().min(0).max(1_000_000).optional(),
  unit: z.string().trim().max(40).nullish(),
  stepValue: z.number().finite().positive().max(100_000).optional(),
  targetDate: isoDate.nullish(),
  pinned: z.boolean().optional(),
  milestoneTitles: z.array(z.string().trim().min(1).max(160)).max(50).optional()
})

export const goalUpdateSchema = z.object({
  id,
  title: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(400).nullable().optional(),
  personIds: z.array(id).max(20).optional(),
  color: hexColor.optional(),
  periodKind: goalPeriodKind.nullable().optional(),
  targetValue: z.number().finite().positive().max(1_000_000).nullable().optional(),
  currentValue: z.number().finite().min(0).max(1_000_000).optional(),
  unit: z.string().trim().max(40).nullable().optional(),
  stepValue: z.number().finite().positive().max(100_000).optional(),
  targetDate: isoDate.nullable().optional(),
  pinned: z.boolean().optional(),
  completed: z.boolean().optional(),
  archived: z.boolean().optional(),
  sortOrder: z.number().int().optional()
})

export const goalToggleStreakDateSchema = z.object({
  goalId: id,
  date: isoDate
})

export const goalAdjustPeriodSchema = z.object({
  goalId: id,
  delta: z.union([z.literal(1), z.literal(-1)]),
  periodKey: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/).optional()
})

export const goalAdjustNumericSchema = z.object({
  goalId: id,
  delta: z.number().finite().min(-1_000_000).max(1_000_000).optional(),
  setValue: z.number().finite().min(0).max(1_000_000).optional()
})

export const goalAddMilestoneSchema = z.object({
  goalId: id,
  title: z.string().trim().min(1).max(160)
})

export const goalMilestoneIdSchema = z.object({
  milestoneId: id
})

const safeRecipeId = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9._-]+$/, 'Invalid recipe id')

export const mealieDashboardSchema = z
  .object({
    days: z.number().int().min(1).max(60).optional()
  })
  .optional()
  .nullable()

export const mealieRecipePhotoSchema = z.object({
  recipeId: safeRecipeId
})

export const mealieMarkMadeSchema = z.object({
  mealPlanId: z.number().int().positive(),
  date: isoDate,
  recipeId: safeRecipeId.nullish(),
  recipeName: z.string().trim().min(1).max(200),
  servings: z.string().trim().max(80).nullish()
})

export const mealieUnmarkMadeSchema = z.object({
  mealPlanId: z.number().int().positive(),
  date: isoDate
})

export const mealiePreviewMoveSchema = z.object({
  mealPlanId: z.number().int().positive(),
  currentDate: isoDate,
  horizonDays: z.number().int().min(1).max(90).optional()
})

export const mealieExecuteMoveSchema = z.object({
  mealPlanId: z.number().int().positive(),
  expectedCurrentDate: isoDate,
  targetDate: isoDate
})

export const mealieHistorySchema = z
  .object({
    limit: z.number().int().min(1).max(200).optional()
  })
  .optional()
  .nullable()

export const kioskOpenMealieSchema = z
  .object({
    url: z.string().trim().url().max(1000).nullish()
  })
  .optional()
  .nullable()
