import { useEffect, useId, useRef, useState } from 'react'
import { useSettings, useSettingsMutation } from '../../api/hooks'
import { ipcInvoke } from '../../api/client'
import { useUi } from '../../stores/uiStore'
import { useToasts } from '../../stores/toastStore'

function MealieIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-7 w-7 fill-none stroke-current"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v15H5.5A1.5 1.5 0 0 0 4 20.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v15h5.5a1.5 1.5 0 0 1 1.5 1.5z" />
    </svg>
  )
}

function PaprikaIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-7 w-7 fill-none stroke-current"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3c1.5 0 2.5 1 2.5 2.5" />
      <path d="M7.5 7.5C5 7.5 4 10 4 13c0 4.5 2.5 8 5.5 8 1.2 0 1.8-.5 2.5-.5s1.3.5 2.5.5c3 0 5.5-3.5 5.5-8 0-3-1-5.5-3.5-5.5-1.5 0-2.5.8-4.5.8s-3-.8-4.5-.8z" />
    </svg>
  )
}

export function RecipesButton() {
  const { data: settings } = useSettings()
  const setSettings = useSettingsMutation()
  const view = useUi((s) => s.view)
  const setView = useUi((s) => s.setView)
  const pushToast = useToasts((s) => s.push)

  const mode = settings?.recipesMode ?? 'paprika'
  const [popoverOpen, setPopoverOpen] = useState(false)
  const triggerId = useId()
  const popoverId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const holdTimer = useRef<number | null>(null)
  const longPressFired = useRef(false)

  useEffect(() => {
    const pop = popoverRef.current
    if (!pop) return
    const onToggle = (e: Event): void => {
      const te = e as ToggleEvent
      const isOpen = te.newState === 'open'
      setPopoverOpen(isOpen)
      if (!isOpen && triggerRef.current) {
        triggerRef.current.focus()
      }
    }
    pop.addEventListener('toggle', onToggle)
    return () => pop.removeEventListener('toggle', onToggle)
  }, [])

  // Dismiss on a fresh pointerdown outside or Escape (avoids pointerup dismissing after long-press)
  useEffect(() => {
    if (!popoverOpen) return
    const onPointerDown = (e: PointerEvent): void => {
      const target = e.target as Node
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      closePopover()
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closePopover()
      }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [popoverOpen])

  const clearHold = (): void => {
    if (holdTimer.current !== null) {
      window.clearTimeout(holdTimer.current)
      holdTimer.current = null
    }
  }

  const openPopover = (): void => {
    const pop = popoverRef.current
    const trig = triggerRef.current
    if (!pop || !trig) return
    if (!CSS.supports('position-area: block-end')) {
      const rect = trig.getBoundingClientRect()
      pop.style.setProperty('--recipes-pop-top', `${rect.bottom + 8}px`)
      pop.style.setProperty('--recipes-pop-right', `${Math.max(12, window.innerWidth - rect.right)}px`)
    }
    if (!pop.matches(':popover-open')) {
      pop.showPopover()
    }
  }

  const closePopover = (): void => {
    const pop = popoverRef.current
    if (pop?.matches(':popover-open')) {
      pop.hidePopover()
    }
  }

  const openMode = (target: 'paprika' | 'mealie'): void => {
    if (target === 'paprika') {
      void ipcInvoke('kiosk:openRecipes', undefined).catch(() => {
        pushToast('Could not launch Paprika')
      })
    } else {
      setView('recipes')
    }
  }

  const handleSelect = (target: 'paprika' | 'mealie'): void => {
    closePopover()
    setSettings.mutate({ recipesMode: target })
    pushToast(`Recipes default: ${target === 'paprika' ? 'Paprika' : 'Mealie'}`)
    openMode(target)
  }

  return (
    <div className="relative flex shrink-0 items-center">
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={popoverOpen}
        aria-controls={popoverId}
        aria-label={`Recipes (default: ${mode === 'paprika' ? 'Paprika' : 'Mealie'}; hold or press Down Arrow to switch)`}
        onPointerDown={(e) => {
          if (e.button !== undefined && e.button !== 0) return
          longPressFired.current = false
          clearHold()
          holdTimer.current = window.setTimeout(() => {
            longPressFired.current = true
            openPopover()
          }, 420)
        }}
        onPointerUp={clearHold}
        onPointerCancel={clearHold}
        onPointerLeave={clearHold}
        onContextMenu={(e) => {
          e.preventDefault()
          longPressFired.current = true
          openPopover()
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault()
            openPopover()
          }
        }}
        onClick={() => {
          if (longPressFired.current) {
            longPressFired.current = false
            return
          }
          openMode(mode)
        }}
        className={`recipes-trigger pressable relative rounded-2xl px-4 py-2.5 text-base font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
          view === 'recipes'
            ? 'bg-card text-ink shadow-card'
            : 'bg-paper-deep/70 text-ink-soft hover:text-ink'
        }`}
      >
        Recipes
        <span aria-hidden="true" className="ml-1.5 inline-block h-2 w-2 rounded-full bg-ember align-middle" />
      </button>

      <div
        ref={popoverRef}
        id={popoverId}
        popover="manual"
        role="radiogroup"
        aria-labelledby={triggerId}
        className="recipes-popover rounded-3xl border-2 border-line bg-paper p-2 shadow-float"
      >
        <div className="flex items-center gap-2">
          {(
            [
              { id: 'mealie', label: 'Mealie', Icon: MealieIcon },
              { id: 'paprika', label: 'Paprika', Icon: PaprikaIcon }
            ] as const
          ).map(({ id, label, Icon }) => {
            const selected = mode === id
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => handleSelect(id)}
                className={`pressable flex h-20 w-20 flex-col items-center justify-center gap-1.5 rounded-2xl border-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                  selected
                    ? 'border-ember bg-ember/12 text-ember-deep'
                    : 'border-transparent bg-paper-deep/60 text-ink-soft hover:text-ink'
                }`}
              >
                <Icon />
                <span className="text-xs font-extrabold">{label}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
