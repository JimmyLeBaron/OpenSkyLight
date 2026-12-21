import { useGospelDaily } from '../../api/hooks'

export function ComeFollowMeView() {
  const { data: daily, isPending } = useGospelDaily()
  const url = daily?.comeFollowMe?.href?.trim() || ''

  return (
    <div className="h-full w-full px-4 pb-4 min-[1500px]:px-5">
      <div className="h-full w-full overflow-hidden rounded-3xl border-2 border-line bg-card shadow-card">
        {url ? (
          <webview src={url} className="h-full w-full" />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-center">
            <p className="font-display text-2xl font-semibold text-ink-soft">
              {isPending
                ? 'Loading this week’s Come, Follow Me lesson…'
                : daily?.connected === false
                  ? 'Connect to Family Hub in Settings to load Come, Follow Me.'
                  : 'This week’s Come, Follow Me lesson link is currently unavailable.'}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
