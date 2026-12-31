import { DEFAULT_SETTINGS, type HomeBackgroundSetting, type HomeBackgroundVariant } from '@shared/types'
import { HOME_GRADIENT_PRESETS, HOME_SOLID_SWATCHES } from '@shared/homeTheme'
import {
  useHomeBackgroundMutations,
  useHomeBackgroundPhotos,
  useSettings,
  useSettingsMutation
} from '../../api/hooks'
import { useToasts } from '../../stores/toastStore'
import { BigButton, FieldLabel, Sheet } from '../../components/ui'
import { CheckIcon, ImageIcon, TrashIcon } from '../../components/icons'

export function HomeBackgroundSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: settings } = useSettings()
  const setSettings = useSettingsMutation()
  const { data: photos } = useHomeBackgroundPhotos()
  const bgMutations = useHomeBackgroundMutations()
  const pushToast = useToasts((s) => s.push)

  const current: HomeBackgroundSetting = settings?.homeBackground ?? DEFAULT_SETTINGS.homeBackground

  const apply = (homeBackground: HomeBackgroundSetting): void => {
    setSettings.mutate({ homeBackground })
  }

  const photoSlots: { variant: HomeBackgroundVariant; label: string; hint: string }[] = [
    { variant: 'light', label: 'Light mode photo', hint: 'Used during daytime / Light mode' },
    { variant: 'dark', label: 'Dark mode photo', hint: 'Used automatically in Dark mode' }
  ]

  return (
    <Sheet open={open} onClose={onClose} title="Home Screen Background">
      <div className="flex flex-col gap-5 pb-3">
        {/* Default */}
        <div>
          <FieldLabel>Theme default</FieldLabel>
          <button
            type="button"
            onClick={() => apply({ kind: 'default' })}
            className={`pressable flex w-full items-center justify-between rounded-2xl border-2 bg-paper px-4 py-3 text-left font-bold ${
              current.kind === 'default' ? 'border-ember text-ink' : 'border-line text-ink-soft'
            }`}
          >
            <span>Paper default (adapts to Light &amp; Dark mode)</span>
            {current.kind === 'default' && <CheckIcon size={20} className="text-ember" />}
          </button>
        </div>

        {/* Gradients */}
        <div>
          <FieldLabel>Gradients</FieldLabel>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {HOME_GRADIENT_PRESETS.map((preset) => {
              const active = current.kind === 'gradient' && current.presetId === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => apply({ kind: 'gradient', presetId: preset.id })}
                  className={`pressable relative flex h-20 items-end overflow-hidden rounded-2xl border-2 p-2.5 text-left transition-all ${
                    active ? 'border-ember ring-2 ring-ember/40' : 'border-line/70'
                  }`}
                  style={{ background: preset.cssLight }}
                >
                  <span
                    className={`rounded-lg px-2 py-0.5 text-xs font-extrabold ${
                      preset.darkInLightMode ? 'bg-black/35 text-white' : 'bg-white/75 text-stone-800'
                    }`}
                  >
                    {preset.label}
                  </span>
                  {active && (
                    <span className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-ember text-white">
                      <CheckIcon size={14} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* Solid colors */}
        <div>
          <FieldLabel>Solid color</FieldLabel>
          <div className="flex flex-wrap items-center gap-2.5">
            {HOME_SOLID_SWATCHES.map((sw) => {
              const active = current.kind === 'solid' && current.color.toLowerCase() === sw.hex.toLowerCase()
              return (
                <button
                  key={sw.id}
                  type="button"
                  title={sw.label}
                  aria-label={sw.label}
                  onClick={() => apply({ kind: 'solid', color: sw.hex })}
                  className={`pressable flex h-12 w-12 items-center justify-center rounded-2xl border-2 ${
                    active ? 'border-ember ring-2 ring-ember/40' : 'border-line/80'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                >
                  {active && <CheckIcon size={20} className="text-ember" />}
                </button>
              )
            })}
            <label
              className="pressable flex h-12 cursor-pointer items-center gap-2 rounded-2xl border-2 border-line bg-paper-deep/60 px-3 text-sm font-bold text-ink-soft"
              title="Pick custom color"
            >
              <input
                type="color"
                value={current.kind === 'solid' ? current.color : '#F3E9DC'}
                onChange={(e) => apply({ kind: 'solid', color: e.target.value })}
                className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent"
              />
              <span>Custom</span>
            </label>
          </div>
        </div>

        {/* Custom photos */}
        <div>
          <FieldLabel>Custom photos</FieldLabel>
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {photoSlots.map(({ variant, label, hint }) => {
                const photo = photos?.[variant] ?? null
                return (
                  <div
                    key={variant}
                    data-home-bg-slot={variant}
                    className="flex flex-col gap-2.5 rounded-2xl border border-line/70 bg-paper-deep/40 p-3.5"
                  >
                    <div className="flex flex-col">
                      <span className="text-sm font-extrabold text-ink">{label}</span>
                      <span className="text-xs font-semibold text-ink-faint">{hint}</span>
                    </div>
                    {photo?.dataUrl && (
                      <button
                        type="button"
                        onClick={() => apply({ kind: 'photo' })}
                        className={`pressable relative h-28 w-full overflow-hidden rounded-xl border-2 ${
                          current.kind === 'photo' ? 'border-ember ring-2 ring-ember/40' : 'border-line'
                        }`}
                      >
                        <img
                          src={photo.dataUrl}
                          alt={`${label} home background`}
                          className="h-full w-full object-cover"
                        />
                        {current.kind === 'photo' && (
                          <span className="absolute top-2 right-2 flex items-center gap-1 rounded-full bg-ember px-2.5 py-1 text-xs font-extrabold text-white">
                            <CheckIcon size={14} /> Active
                          </span>
                        )}
                      </button>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <BigButton
                        variant="primary"
                        disabled={bgMutations.pickFile.isPending}
                        onClick={() =>
                          bgMutations.pickFile.mutate(
                            { variant },
                            {
                              onError: (err) => pushToast(err.message)
                            }
                          )
                        }
                      >
                        <span className="flex items-center gap-2">
                          <ImageIcon size={18} />
                          {photo?.dataUrl ? 'Change…' : 'Choose…'}
                        </span>
                      </BigButton>
                      {photo?.dataUrl && (
                        <BigButton
                          variant="ghost"
                          disabled={bgMutations.clear.isPending}
                          onClick={() => bgMutations.clear.mutate({ variant })}
                        >
                          <span className="flex items-center gap-1.5 text-ink-soft">
                            <TrashIcon size={16} /> Remove
                          </span>
                        </BigButton>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
            <p className="text-xs font-semibold text-ink-faint">
              Tip: If only one photo is uploaded, it is used in both modes. You can also upload both photos from your phone in the Companion app under Settings → Display.
            </p>
          </div>
        </div>
      </div>
    </Sheet>
  )
}
