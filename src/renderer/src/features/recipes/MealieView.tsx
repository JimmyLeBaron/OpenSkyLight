import { useSettings } from '../../api/hooks'

export function MealieView() {
  const { data: settings } = useSettings()
  const url = settings?.mealieUrl || 'https://mealie.lebaron-server.duckdns.org'

  return (
    <div className="h-full w-full px-4 pb-4 min-[1500px]:px-5">
      <div className="h-full w-full overflow-hidden rounded-3xl border-2 border-line bg-card shadow-card">
        <iframe
          src={url}
          title="Mealie Recipes"
          className="h-full w-full border-0"
          allow="clipboard-read; clipboard-write"
        />
      </div>
    </div>
  )
}
