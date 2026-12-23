import React, { Component, type ComponentType, type ReactNode, useEffect } from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import type { InstalledExtensionDto } from '@shared/extensions'
import { rpc } from '../api/client'

export interface CompanionExtensionDefinition {
  pages?: Record<string, ComponentType<Record<string, never>>>
}

interface CompanionExtensionRegistryState {
  defs: Record<string, CompanionExtensionDefinition>
  loadedKeys: Record<string, string>
  register: (id: string, def: CompanionExtensionDefinition) => void
  unregister: (id: string) => void
  markLoaded: (id: string, key: string) => void
}

export const useCompanionExtensionRegistry = create<CompanionExtensionRegistryState>((set) => ({
  defs: {},
  loadedKeys: {},
  register: (id, def) => set((s) => ({ defs: { ...s.defs, [id]: def } })),
  unregister: (id) =>
    set((s) => {
      const nextDefs = { ...s.defs }
      const nextKeys = { ...s.loadedKeys }
      delete nextDefs[id]
      delete nextKeys[id]
      return { defs: nextDefs, loadedKeys: nextKeys }
    }),
  markLoaded: (id, key) => set((s) => ({ loadedKeys: { ...s.loadedKeys, [id]: key } }))
}))

function useCompanionExtensionQuery<T = unknown>(
  extensionId: string,
  method: string,
  payload?: unknown,
  opts?: { staleTime?: number; enabled?: boolean }
) {
  return useQuery<T>({
    queryKey: ['companionExt', extensionId, method, payload ?? null],
    queryFn: () => rpc('extensions:invoke', { extensionId, method, payload }) as Promise<T>,
    staleTime: opts?.staleTime ?? 60_000,
    enabled: opts?.enabled ?? true
  })
}

function useCompanionExtensionMutation<TInput = unknown, TOutput = unknown>(
  extensionId: string,
  method: string,
  opts?: { invalidate?: boolean; onSuccess?: (data: TOutput) => void }
) {
  const qc = useQueryClient()
  return useMutation<TOutput, Error, TInput>({
    mutationFn: (input) =>
      rpc('extensions:invoke', { extensionId, method, payload: input }) as Promise<TOutput>,
    onSuccess: (data) => {
      if (opts?.invalidate !== false) {
        void qc.invalidateQueries({ queryKey: ['companionExt', extensionId] })
      }
      opts?.onSuccess?.(data)
    }
  })
}

function useInvalidateCompanionExtension(extensionId: string) {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['companionExt', extensionId] })
  }
}

function useCompanionPeople() {
  return useQuery({
    queryKey: ['companionPeople'],
    queryFn: () => rpc('people:list', undefined),
    staleTime: 60_000
  })
}

function useCompanionSettings() {
  return useQuery({
    queryKey: ['companionSettings'],
    queryFn: () => rpc('settings:getAll', undefined),
    staleTime: 60_000
  })
}

export interface OslCompanionSdk {
  React: typeof React
  jsxRuntime: typeof jsxRuntime
  invoke: <T = unknown>(extensionId: string, method: string, payload?: unknown) => Promise<T>
  useExtensionQuery: typeof useCompanionExtensionQuery
  useExtensionMutation: typeof useCompanionExtensionMutation
  useInvalidateExtension: typeof useInvalidateCompanionExtension
  usePeople: typeof useCompanionPeople
  useSettings: typeof useCompanionSettings
  register: (extensionId: string, def: CompanionExtensionDefinition) => void
}

declare global {
  interface Window {
    __OSL_COMPANION_SDK__?: OslCompanionSdk
  }
}

let initialized = false

export function initCompanionExtensionSdk(): void {
  if (initialized) return
  initialized = true
  window.__OSL_COMPANION_SDK__ = {
    React,
    jsxRuntime,
    invoke: <T = unknown,>(extensionId: string, method: string, payload?: unknown) =>
      rpc('extensions:invoke', { extensionId, method, payload }) as Promise<T>,
    useExtensionQuery: useCompanionExtensionQuery,
    useExtensionMutation: useCompanionExtensionMutation,
    useInvalidateExtension: useInvalidateCompanionExtension,
    usePeople: useCompanionPeople,
    useSettings: useCompanionSettings,
    register: (extensionId, def) => useCompanionExtensionRegistry.getState().register(extensionId, def)
  }
}

export function useCompanionExtensions(enabled: boolean) {
  return useQuery<InstalledExtensionDto[]>({
    queryKey: ['companionExtensions'],
    queryFn: () => rpc('extensions:list', undefined),
    enabled,
    staleTime: 60_000
  })
}

export function useCompanionExtensionSync(extensions: InstalledExtensionDto[]): void {
  useEffect(() => {
    initCompanionExtensionSdk()
    const state = useCompanionExtensionRegistry.getState()
    const activeIds = new Set<string>()

    for (const ext of extensions) {
      if (!ext.enabled || !ext.hasCompanionBundle || !ext.manifest.entry.companion) continue
      activeIds.add(ext.id)
      const key = `${ext.manifest.version}:${ext.installedAt ?? ''}`
      if (state.loadedKeys[ext.id] !== key) {
        state.markLoaded(ext.id, key)
        document.querySelectorAll(`[data-osl-comp-ext="${CSS.escape(ext.id)}"]`).forEach((el) => el.remove())
        const bust = encodeURIComponent(key)
        if (ext.hasStyleBundle && ext.manifest.entry.style) {
          const link = document.createElement('link')
          link.rel = 'stylesheet'
          link.href = `/ext/${ext.id}/${ext.manifest.entry.style}?v=${bust}`
          link.dataset.oslCompExt = ext.id
          document.head.appendChild(link)
        }
        const script = document.createElement('script')
        script.src = `/ext/${ext.id}/${ext.manifest.entry.companion}?v=${bust}`
        script.async = true
        script.dataset.oslCompExt = ext.id
        document.head.appendChild(script)
      }
    }

    for (const loadedId of Object.keys(state.loadedKeys)) {
      if (!activeIds.has(loadedId)) {
        document.querySelectorAll(`[data-osl-comp-ext="${CSS.escape(loadedId)}"]`).forEach((el) => el.remove())
        state.unregister(loadedId)
      }
    }
  }, [extensions])
}

export class CompanionExtensionErrorBoundary extends Component<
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
        <div className="rounded-2xl bg-card p-5 text-center shadow-card">
          <div className="text-base font-extrabold text-ember-deep">{this.props.name} failed to render</div>
          <div className="mt-1 text-xs font-semibold text-ink-faint">{this.state.error.message}</div>
        </div>
      )
    }
    return this.props.children
  }
}
