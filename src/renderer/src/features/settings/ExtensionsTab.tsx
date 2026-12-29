import { useState } from 'react'
import type { ExtensionUpdateInfoDto, InstalledExtensionDto } from '@shared/extensions'
import { useExtensionMutations, useExtensions, useSettings, useSettingsMutation } from '../../api/hooks'
import { ExtensionErrorBoundary, useExtensionRegistry } from '../../extensions/extensionRuntime'
import { useToasts } from '../../stores/toastStore'
import { BigButton, FieldLabel, Sheet, Toggle } from '../../components/ui'
import { OskInput } from '../../components/Osk'

export function ExtensionsTab() {
  const { data: extensions = [], isPending } = useExtensions()
  const { data: settings } = useSettings()
  const patchSettings = useSettingsMutation()
  const mutations = useExtensionMutations()
  const defs = useExtensionRegistry((s) => s.defs)
  const pushToast = useToasts((s) => s.push)

  const [repoInput, setRepoInput] = useState('')
  const [updates, setUpdates] = useState<Record<string, ExtensionUpdateInfoDto>>({})
  const [configuring, setConfiguring] = useState<InstalledExtensionDto | null>(null)

  const handleInstallGitHub = (): void => {
    const trimmed = repoInput.trim()
    if (!trimmed) return
    mutations.installGitHub.mutate(
      { repo: trimmed },
      {
        onSuccess: (ext) => {
          setRepoInput('')
          pushToast(`Installed ${ext.manifest.name} v${ext.manifest.version}`)
        },
        onError: (err: Error) => pushToast(err.message)
      }
    )
  }

  const handleCheckUpdates = (): void => {
    mutations.checkUpdates.mutate(undefined, {
      onSuccess: (list) => {
        const map: Record<string, ExtensionUpdateInfoDto> = {}
        let available = 0
        for (const item of list) {
          map[item.id] = item
          if (item.hasUpdate) available++
        }
        setUpdates(map)
        pushToast(available > 0 ? `${available} extension update(s) available` : 'All extensions are up to date')
      },
      onError: (err: Error) => pushToast(err.message)
    })
  }

  const SettingsComp = configuring ? defs[configuring.id]?.settings : undefined

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl bg-paper-deep/40 p-4">
        <FieldLabel>Install extension from GitHub</FieldLabel>
        <p className="mb-3 text-sm font-semibold text-ink-soft">
          Paste a GitHub repository (e.g. <span className="font-mono text-xs">owner/openskylight-ext</span>) with a
          published Release zip. Only install extensions from authors you trust.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <OskInput
            value={repoInput}
            onChange={setRepoInput}
            placeholder="owner/repo or https://github.com/owner/repo"
            className="min-h-12 flex-1 rounded-xl border border-line bg-card px-3.5 text-base font-semibold text-ink outline-none focus:border-ember"
          />
          <BigButton
            onClick={handleInstallGitHub}
            disabled={!repoInput.trim() || mutations.installGitHub.isPending}
          >
            {mutations.installGitHub.isPending ? 'Installing…' : 'Install'}
          </BigButton>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-2xl bg-paper-deep/40 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-extrabold text-ink">Auto-update extensions</div>
          <p className="text-xs font-semibold text-ink-soft">
            Check every 6 hours and install new releases automatically. Broken updates roll back.
          </p>
        </div>
        <Toggle
          checked={settings?.autoUpdateExtensions !== false}
          onChange={(autoUpdateExtensions) => patchSettings.mutate({ autoUpdateExtensions })}
          label="Auto-update extensions"
        />
      </div>

      <div className="flex items-center justify-between gap-2">
        <FieldLabel>Installed extensions ({extensions.length})</FieldLabel>
        {extensions.length > 0 && (
          <BigButton
            variant="ghost"
            onClick={handleCheckUpdates}
            disabled={mutations.checkUpdates.isPending}
          >
            {mutations.checkUpdates.isPending ? 'Checking…' : 'Check for updates'}
          </BigButton>
        )}
      </div>

      {isPending ? (
        <p className="text-sm font-semibold text-ink-faint">Loading extensions…</p>
      ) : extensions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line p-6 text-center">
          <p className="text-base font-bold text-ink-soft">No extensions installed yet</p>
          <p className="mt-1 text-sm font-semibold text-ink-faint">
            Install an extension from GitHub above, or drop a built extension folder into your OpenSkyLight extensions
            directory.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {extensions.map((ext) => {
            const upd = updates[ext.id]
            const hasSettingsPanel = ext.enabled && Boolean(defs[ext.id]?.settings)
            return (
              <div
                key={ext.id}
                data-extension-id={ext.id}
                className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-lg font-bold text-ink">{ext.manifest.name}</span>
                      <span className="rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-extrabold text-ink-soft">
                        v{ext.manifest.version}
                      </span>
                      {upd?.hasUpdate && upd.latestVersion && (
                        <span className="rounded-full bg-ember px-2.5 py-0.5 text-xs font-extrabold text-white">
                          v{upd.latestVersion} available
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-semibold text-ink-soft">{ext.manifest.description}</p>
                    <p className="mt-1 text-xs font-semibold text-ink-faint">
                      {[
                        ext.manifest.author ? `By ${ext.manifest.author}` : null,
                        `${ext.manifest.tiles.length} ${ext.manifest.tiles.length === 1 ? 'tile' : 'tiles'}`,
                        ext.manifest.pages.length > 0
                          ? `${ext.manifest.pages.length} ${ext.manifest.pages.length === 1 ? 'page' : 'pages'}`
                          : null,
                        ext.manifest.companionPages.length > 0 ? 'Phone Companion' : null
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {ext.loadError && (
                      <p className="mt-2 rounded-xl bg-ember/15 px-3 py-1.5 text-xs font-bold text-ember-deep">
                        Load error: {ext.loadError}
                      </p>
                    )}
                  </div>
                  <Toggle
                    checked={ext.enabled}
                    onChange={(enabled) =>
                      mutations.setEnabled.mutate(
                        { id: ext.id, enabled },
                        { onError: (err: Error) => pushToast(err.message) }
                      )
                    }
                    label={`Enable ${ext.manifest.name}`}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-line/60 pt-3">
                  {hasSettingsPanel && (
                    <BigButton variant="ghost" onClick={() => setConfiguring(ext)}>
                      Configure
                    </BigButton>
                  )}
                  {upd?.hasUpdate && upd.repo && (
                    <BigButton
                      onClick={() =>
                        mutations.installGitHub.mutate(
                          { repo: upd.repo! },
                          {
                            onSuccess: (updated) => {
                              setUpdates((prev) => {
                                const next = { ...prev }
                                delete next[ext.id]
                                return next
                              })
                              pushToast(`Updated ${updated.manifest.name} to v${updated.manifest.version}`)
                            },
                            onError: (err: Error) => pushToast(err.message)
                          }
                        )
                      }
                      disabled={mutations.installGitHub.isPending}
                    >
                      Update to v{upd.latestVersion}
                    </BigButton>
                  )}
                  <div className="flex-1" />
                  <BigButton
                    variant="ghost"
                    onClick={() =>
                      mutations.uninstall.mutate(
                        { id: ext.id, purgeData: false },
                        {
                          onSuccess: () => pushToast(`Uninstalled ${ext.manifest.name}`),
                          onError: (err: Error) => pushToast(err.message)
                        }
                      )
                    }
                    disabled={mutations.uninstall.isPending}
                  >
                    Uninstall
                  </BigButton>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Sheet
        open={configuring !== null}
        onClose={() => setConfiguring(null)}
        title={configuring ? `${configuring.manifest.name} Settings` : 'Extension Settings'}
      >
        {configuring && SettingsComp ? (
          <ExtensionErrorBoundary name={configuring.manifest.name}>
            <SettingsComp extensionId={configuring.id} />
          </ExtensionErrorBoundary>
        ) : (
          <p className="text-sm font-semibold text-ink-faint">No settings panel available.</p>
        )}
      </Sheet>
    </div>
  )
}
