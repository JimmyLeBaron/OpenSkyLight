import type { IpcChannel } from './contract'

/**
 * Channels the phone companion HTTP API will dispatch once paired.
 * Includes family data (lists, meals, chores, events) as well as
 * household calendar & display settings so setup can be done from a phone.
 */
export const COMPANION_CHANNELS: ReadonlySet<IpcChannel> = new Set<IpcChannel>([
  'lists:getAll',
  'lists:create',
  'lists:update',
  'lists:delete',
  'listItems:add',
  'listItems:toggle',
  'listItems:delete',
  'listItems:clearChecked',
  'meals:getRange',
  'meals:set',
  'chores:list',
  'chores:create',
  'chores:update',
  'chores:getDay',
  'chores:complete',
  'chores:uncomplete',
  'stars:balances',
  'events:getOccurrences',
  'people:list',
  'people:create',
  'people:update',
  'people:delete',
  'settings:getAll',
  'settings:set',
  'weather:searchCity',
  'sync:now',
  'sync:getStatus',
  'calendars:list',
  'calendars:create',
  'calendars:update',
  'calendars:delete',
  'ics:add',
  'caldav:getStatus',
  'caldav:connect',
  'caldav:disconnect',
  'caldav:listRemoteCalendars',
  'caldav:setCalendarSelected',
  'google:getStatus',
  'google:setCredentials',
  'google:startPhoneAuth',
  'google:finishPhoneAuth',
  'google:disconnect',
  'google:listRemoteCalendars',
  'google:setCalendarSelected'
])
