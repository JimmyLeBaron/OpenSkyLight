import { useSettings } from '../../api/hooks'
import { ipcInvoke } from '../../api/client'
import { useToasts } from '../../stores/toastStore'
import { BigButton } from '../../components/ui'

export function MealieView() {
  const { data: settings } = useSettings()
  const pushToast = useToasts((s) => s.push)
  const url = settings?.mealieUrl?.trim() || ''

  const openPwa = (): void => {
    void ipcInvoke('kiosk:openMealie', undefined).catch((err: Error) => {
      pushToast(err?.message || 'Could not launch Mealie')
    })
  }

  return (
    <div className="flex h-full w-full items-center justify-center px-4 pb-4">
      <div className="flex max-w-md flex-col items-center gap-4 rounded-3xl border-2 border-line bg-card p-8 text-center shadow-card">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-ember/12 text-ember-deep">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-9 w-9 fill-none stroke-current"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v15H5.5A1.5 1.5 0 0 0 4 20.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v15h5.5a1.5 1.5 0 0 1 1.5 1.5z" />
          </svg>
        </div>
        {url ? (
          <>
            <h2 className="font-display text-2xl font-semibold text-ink">Mealie opens full-screen</h2>
            <p className="text-base font-semibold text-ink-soft">
              Launch Mealie as a standalone full-screen app to browse recipes, cook, and plan meals. Use your kiosk
              Home switcher to return here.
            </p>
            <BigButton onClick={openPwa}>Open Mealie</BigButton>
          </>
        ) : (
          <p className="font-display text-xl font-semibold text-ink-soft">
            Configure your Mealie URL in Settings → Recipes &amp; Meals.
          </p>
        )}
      </div>
    </div>
  )
}
