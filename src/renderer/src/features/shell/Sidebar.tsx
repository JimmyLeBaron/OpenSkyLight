import { extensionViewId, isExtensionView } from '@shared/extensions'
import { DEFAULT_SETTINGS } from '@shared/types'
import { useExtensions, useSettings } from '../../api/hooks'
import { ipcInvoke } from '../../api/client'
import { isCalendarView, useUi } from '../../stores/uiStore'
import { useToasts } from '../../stores/toastStore'
import {
  BookOpenIcon,
  CalendarIcon,
  CheckSquareIcon,
  HomeIcon,
  ListIcon,
  TagIcon,
  TargetIcon,
  TreeIcon
} from '../../components/icons'

type SidebarItemId = 'home' | 'calendar' | 'chores' | 'lists' | 'goals' | 'gratitude' | 'bargains' | 'recipes'

const SIDEBAR_ITEMS: {
  id: SidebarItemId
  label: string
  Icon: typeof HomeIcon
}[] = [
  { id: 'home', label: 'Home', Icon: HomeIcon },
  { id: 'calendar', label: 'Calendar', Icon: CalendarIcon },
  { id: 'chores', label: 'Chores', Icon: CheckSquareIcon },
  { id: 'lists', label: 'Lists', Icon: ListIcon },
  { id: 'goals', label: 'Goals', Icon: TargetIcon },
  { id: 'gratitude', label: 'Tree', Icon: TreeIcon },
  { id: 'bargains', label: 'Deals', Icon: TagIcon },
  { id: 'recipes', label: 'Recipes', Icon: BookOpenIcon }
]

export function Sidebar() {
  const { data: settings } = useSettings()
  const { data: extensions = [] } = useExtensions()
  const view = useUi((s) => s.view)
  const lastCalendarView = useUi((s) => s.lastCalendarView)
  const setView = useUi((s) => s.setView)
  const pushToast = useToasts((s) => s.push)

  const navLayout = settings?.navLayout ?? DEFAULT_SETTINGS.navLayout
  if (navLayout !== 'vertical') return null

  const visibleTabs = settings?.visibleTabs ?? DEFAULT_SETTINGS.visibleTabs
  const extensionNavTabs = settings?.extensionNavTabs ?? DEFAULT_SETTINGS.extensionNavTabs
  const recipesMode = settings?.recipesMode ?? 'paprika'
  const navExtensionPages = extensions
    .filter((ext) => ext.enabled)
    .flatMap((ext) =>
      ext.manifest.pages
        .filter((p) => p.showInNav)
        .map((p) => ({ value: extensionViewId(ext.id, p.id), label: p.label }))
    )
    .filter((p) => extensionNavTabs[p.value] !== false)
  const activeId: string = isCalendarView(view)
    ? 'calendar'
    : isExtensionView(view)
      ? navExtensionPages.some((p) => p.value === view)
        ? view
        : ''
      : view

  const items = SIDEBAR_ITEMS.filter((item) =>
    item.id === 'home' || item.id === 'calendar' ? true : visibleTabs[item.id] !== false
  )

  return (
    <aside
      aria-label="Primary navigation"
      className="flex w-24 shrink-0 flex-col gap-2 overflow-y-auto px-3 pb-4 min-[1500px]:w-28"
    >
      <div className="flex flex-1 flex-col gap-1.5 rounded-3xl bg-paper-deep/85 p-2 shadow-card backdrop-blur-md">
        {items.map(({ id, label, Icon }) => {
          const active = activeId === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (id === 'calendar') {
                  setView(lastCalendarView)
                } else if (id === 'recipes' && recipesMode === 'paprika') {
                  void ipcInvoke('kiosk:openRecipes', undefined).catch(() => {
                    pushToast('Could not launch Paprika')
                  })
                } else {
                  setView(id)
                }
              }}
              className={`pressable flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2.5 text-center transition-colors ${
                active
                  ? 'bg-card text-ember-deep shadow-card'
                  : 'text-ink-soft hover:bg-card/50 hover:text-ink'
              }`}
            >
              <Icon size={24} />
              <span className="text-xs font-extrabold leading-tight">{label}</span>
            </button>
          )
        })}
        {navExtensionPages.map((opt) => {
          const active = activeId === opt.value
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setView(opt.value)}
              className={`pressable flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2.5 text-center transition-colors ${
                active
                  ? 'bg-card text-ember-deep shadow-card'
                  : 'text-ink-soft hover:bg-card/50 hover:text-ink'
              }`}
            >
              <BookOpenIcon size={24} />
              <span className="text-xs font-extrabold leading-tight">{opt.label}</span>
            </button>
          )
        })}
      </div>
    </aside>
  )
}
