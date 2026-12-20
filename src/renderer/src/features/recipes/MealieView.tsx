import { useSettings } from '../../api/hooks'

export function MealieView() {
  const { data: settings } = useSettings()
  const url = settings?.mealieUrl?.trim() || ''

  return (
    <div className="h-full w-full px-4 pb-4 min-[1500px]:px-5">
      <div className="h-full w-full overflow-hidden rounded-3xl border-2 border-line bg-card shadow-card">
        {url ? (
          <iframe
            src={url}
            title="Mealie Recipes"
            className="h-full w-full border-0"
            allow="clipboard-read; clipboard-write"
          />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-center">
            <p className="font-display text-2xl font-semibold text-ink-soft">
              Configure your Mealie URL in Settings → Meals &amp; Recipes.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
