import React, { Component, type ComponentType, type ReactNode, useEffect } from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import type { InstalledExtensionDto } from '@shared/extensions'
import type { CalendarViewKind, HomeTile } from '@shared/types'
import { ipcInvoke } from '../api/client'
import { useAuthStatus, useExtensions, usePeople, useSettings } from '../api/hooks'
import { useToasts } from '../stores/toastStore'
import { useUi, ZONE } from '../stores/uiStore'
import { textOn } from '../lib/format'
import { BigButton, Dialog, FieldLabel, IconButton, SegmentedControl, Sheet, Toggle } from '../components/ui'
import { OskInput, OskTextarea } from '../components/Osk'
import { PinDialog } from '../components/PinDialog'
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  LockIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
  XIcon
} from '../components/icons'

export interface ExtensionTileComponentProps {
  tile: HomeTile
  compact: boolean
}

export interface ExtensionRendererDefinition {
  tiles?: Record<string, ComponentType<ExtensionTileComponentProps>>
  pages?: Record<string, ComponentType<Record<string, never>>>
  settings?: ComponentType<{ extensionId: string }>
  overlay?: ComponentType<Record<string, never>>
}

interface ExtensionRegistryState {
  defs: Record<string, ExtensionRendererDefinition>
  loadedKeys: Record<string, string>
  register: (id: string, def: ExtensionRendererDefinition) => void
  unregister: (id: string) => void
  markLoaded: (id: string, key: string) => void
}

export const useExtensionRegistry = create<ExtensionRegistryState>((set) => ({
  defs: {},
  loadedKeys: {},
  register: (id, def) =>
    set((s) => ({
      defs: { ...s.defs, [id]: def }
    })),
  unregister: (id) =>
    set((s) => {
      const nextDefs = { ...s.defs }
      const nextKeys = { ...s.loadedKeys }
      delete nextDefs[id]
      delete nextKeys[id]
      return { defs: nextDefs, loadedKeys: nextKeys }
    }),
  markLoaded: (id, key) =>
    set((s) => ({
      loadedKeys: { ...s.loadedKeys, [id]: key }
    }))
}))

function SdkTileTitle({ children }: { children: ReactNode }) {
  return (
    <div className="mb-1.5 shrink-0 text-xs font-extrabold tracking-wide text-ink-faint uppercase">{children}</div>
  )
}

function SdkPlaceholder({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center p-2 text-center text-sm font-bold text-ink-faint">
      {children}
    </div>
  )
}

function useExtensionQuery<T = unknown>(
  extensionId: string,
  method: string,
  payload?: unknown,
  opts?: { staleTime?: number; refetchInterval?: number | false; enabled?: boolean }
) {
  return useQuery<T>({
    queryKey: ['ext', extensionId, method, payload ?? null],
    queryFn: () => ipcInvoke('extensions:invoke', { extensionId, method, payload }) as Promise<T>,
    staleTime: opts?.staleTime ?? 60_000,
    refetchInterval: opts?.refetchInterval,
    enabled: opts?.enabled ?? true
  })
}

function useExtensionMutation<TInput = unknown, TOutput = unknown>(
  extensionId: string,
  method: string,
  opts?: { invalidate?: boolean; onSuccess?: (data: TOutput) => void }
) {
  const qc = useQueryClient()
  return useMutation<TOutput, Error, TInput>({
    mutationFn: (input) =>
      ipcInvoke('extensions:invoke', { extensionId, method, payload: input }) as Promise<TOutput>,
    onSuccess: (data) => {
      if (opts?.invalidate !== false) {
        void qc.invalidateQueries({ queryKey: ['ext', extensionId] })
      }
      opts?.onSuccess?.(data)
    },
    onError: (err) => useToasts.getState().push(err.message)
  })
}

function useInvalidateExtension(extensionId: string) {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['ext', extensionId] })
  }
}

function useExtensionSettings(extensionId: string) {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: ['extSettings', extensionId],
    queryFn: () => ipcInvoke('extensions:getSettings', { id: extensionId })
  })
  const mutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) => ipcInvoke('extensions:setSettings', { id: extensionId, patch }),
    onSuccess: (next) => {
      qc.setQueryData(['extSettings', extensionId], next)
      void qc.invalidateQueries({ queryKey: ['ext', extensionId] })
    }
  })
  return {
    settings: query.data ?? {},
    isPending: query.isPending,
    isSaving: mutation.isPending,
    save: mutation.mutate,
    saveAsync: mutation.mutateAsync
  }
}

export interface OslRendererSdk {
  React: typeof React
  jsxRuntime: typeof jsxRuntime
  invoke: <T = unknown>(extensionId: string, method: string, payload?: unknown) => Promise<T>
  useExtensionQuery: typeof useExtensionQuery
  useExtensionMutation: typeof useExtensionMutation
  useInvalidateExtension: typeof useInvalidateExtension
  useExtensionSettings: typeof useExtensionSettings
  usePeople: typeof usePeople
  useSettings: typeof useSettings
  useAuthStatus: typeof useAuthStatus
  verifyPin: (pin: string) => Promise<{ valid: boolean }>
  pushToast: (msg: string) => void
  navigate: (view: CalendarViewKind) => void
  register: (extensionId: string, def: ExtensionRendererDefinition) => void
  ui: {
    TileTitle: typeof SdkTileTitle
    Placeholder: typeof SdkPlaceholder
    BigButton: typeof BigButton
    FieldLabel: typeof FieldLabel
    Toggle: typeof Toggle
    Dialog: typeof Dialog
    Sheet: typeof Sheet
    IconButton: typeof IconButton
    SegmentedControl: typeof SegmentedControl
    OskInput: typeof OskInput
    OskTextarea: typeof OskTextarea
    PinDialog: typeof PinDialog
  }
  icons: {
    ChevronLeftIcon: typeof ChevronLeftIcon
    ChevronRightIcon: typeof ChevronRightIcon
    PlusIcon: typeof PlusIcon
    XIcon: typeof XIcon
    CheckIcon: typeof CheckIcon
    TrashIcon: typeof TrashIcon
    PencilIcon: typeof PencilIcon
    LockIcon: typeof LockIcon
  }
  format: {
    textOn: typeof textOn
    ZONE: typeof ZONE
  }
}

declare global {
  interface Window {
    __OSL_SDK__?: OslRendererSdk
  }
}

let sdkInitialized = false

export function initExtensionSdk(): void {
  if (sdkInitialized) return
  sdkInitialized = true
  window.__OSL_SDK__ = {
    React,
    jsxRuntime,
    invoke: <T = unknown,>(extensionId: string, method: string, payload?: unknown) =>
      ipcInvoke('extensions:invoke', { extensionId, method, payload }) as Promise<T>,
    useExtensionQuery,
    useExtensionMutation,
    useInvalidateExtension,
    useExtensionSettings,
    usePeople,
    useSettings,
    useAuthStatus,
    verifyPin: (pin: string) => ipcInvoke('auth:verifyPin', { pin }),
    pushToast: (msg: string) => useToasts.getState().push(msg),
    navigate: (view) => useUi.getState().setView(view),
    register: (extensionId, def) => useExtensionRegistry.getState().register(extensionId, def),
    ui: {
      TileTitle: SdkTileTitle,
      Placeholder: SdkPlaceholder,
      BigButton,
      FieldLabel,
      Toggle,
      Dialog,
      Sheet,
      IconButton,
      SegmentedControl,
      OskInput,
      OskTextarea,
      PinDialog
    },
    icons: {
      ChevronLeftIcon,
      ChevronRightIcon,
      PlusIcon,
      XIcon,
      CheckIcon,
      TrashIcon,
      PencilIcon,
      LockIcon
    },
    format: {
      textOn,
      ZONE
    }
  }
}

function removeExtensionDomNodes(id: string): void {
  document.querySelectorAll(`[data-osl-ext-id="${CSS.escape(id)}"]`).forEach((el) => el.remove())
}

function loadExtensionBundle(ext: InstalledExtensionDto, key: string): void {
  removeExtensionDomNodes(ext.id)
  const bust = encodeURIComponent(key)

  if (ext.hasStyleBundle && ext.manifest.entry.style) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = `osl-ext://${ext.id}/${ext.manifest.entry.style}?v=${bust}`
    link.dataset.oslExtId = ext.id
    document.head.appendChild(link)
  }

  if (ext.hasRendererBundle && ext.manifest.entry.renderer) {
    const script = document.createElement('script')
    script.src = `osl-ext://${ext.id}/${ext.manifest.entry.renderer}?v=${bust}`
    script.async = true
    script.dataset.oslExtId = ext.id
    script.onerror = () => {
      console.error(`[extensions:${ext.id}] failed to load renderer bundle`)
    }
    document.head.appendChild(script)
  }
}

/** Keeps loaded renderer bundles in sync with installed & enabled extensions. */
export function useExtensionRuntimeSync(): void {
  const { data: extensions = [] } = useExtensions()

  useEffect(() => {
    initExtensionSdk()
    const state = useExtensionRegistry.getState()
    const activeIds = new Set<string>()

    for (const ext of extensions) {
      if (!ext.enabled || !ext.hasRendererBundle) continue
      activeIds.add(ext.id)
      const key = `${ext.manifest.version}:${ext.installedAt ?? ''}`
      if (state.loadedKeys[ext.id] !== key) {
        state.markLoaded(ext.id, key)
        loadExtensionBundle(ext, key)
      }
    }

    for (const loadedId of Object.keys(state.loadedKeys)) {
      if (!activeIds.has(loadedId)) {
        removeExtensionDomNodes(loadedId)
        state.unregister(loadedId)
      }
    }
  }, [extensions])
}

export function ExtensionOverlays() {
  const { data: extensions = [] } = useExtensions()
  const defs = useExtensionRegistry((s) => s.defs)
  return (
    <>
      {extensions.map((ext) => {
        if (!ext.enabled) return null
        const Overlay = defs[ext.id]?.overlay
        if (!Overlay) return null
        return (
          <ExtensionErrorBoundary key={ext.id} name={ext.manifest.name}>
            <Overlay />
          </ExtensionErrorBoundary>
        )
      })}
    </>
  )
}

export class ExtensionErrorBoundary extends Component<
  { name: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full flex-col items-center justify-center p-3 text-center">
          <div className="text-sm font-extrabold text-ember-deep">{this.props.name} encountered an error</div>
          <div className="mt-1 line-clamp-2 text-xs font-semibold text-ink-faint">{this.state.error.message}</div>
        </div>
      )
    }
    return this.props.children
  }
}
