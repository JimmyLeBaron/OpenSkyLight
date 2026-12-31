import { useEffect, useId, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { create } from 'zustand'
import Keyboard from 'react-simple-keyboard'
import 'react-simple-keyboard/build/css/index.css'
import { appendDictatedText } from '@shared/stt'
import { ipcInvoke } from '../api/client'
import { startMicCapture, type MicCaptureHandle } from '../lib/audioCapture'
import { useToasts } from '../stores/toastStore'

interface OskTarget {
  id: string
  get: () => string
  set: (value: string) => void
}

interface OskState {
  target: OskTarget | null
  /** bumped when the focused input's value changes from physical typing */
  echo: number
  open(target: OskTarget): void
  close(): void
  /** close only if `id` is still the active target (used by input blur) */
  closeIf(id: string): void
  bump(): void
}

export const useOsk = create<OskState>((set) => ({
  target: null,
  echo: 0,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
  closeIf: (id) => set((s) => (s.target?.id === id ? { target: null } : {})),
  bump: () => set((s) => ({ echo: s.echo + 1 }))
}))

export function OskInput({
  value,
  onChange,
  placeholder,
  autoFocus,
  className = ''
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  autoFocus?: boolean
  className?: string
}) {
  const id = useId()
  const valRef = useRef(value)
  const cbRef = useRef(onChange)
  valRef.current = value
  cbRef.current = onChange
  const { open, bump, target } = useOsk()

  return (
    <input
      type="text"
      value={value}
      placeholder={placeholder}
      autoFocus={autoFocus}
      onFocus={(e) => {
        open({ id, get: () => valRef.current, set: (v) => cbRef.current(v) })
        e.target.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }}
      onClick={(e) => {
        if (useOsk.getState().target?.id !== id) {
          open({ id, get: () => valRef.current, set: (v) => cbRef.current(v) })
          e.currentTarget.scrollIntoView({ block: 'center', behavior: 'smooth' })
        }
      }}
      onBlur={() => {
        // keyboard keys preventDefault on mousedown, so blur means a real tap elsewhere
        window.setTimeout(() => useOsk.getState().closeIf(id), 150)
      }}
      onChange={(e) => {
        onChange(e.target.value)
        if (target?.id === id) bump()
      }}
      className={`min-h-14 w-full rounded-2xl border-2 border-line bg-card px-4 text-xl font-semibold text-ink placeholder:text-ink-faint focus:border-ember focus:outline-none ${className}`}
    />
  )
}

export function OskTextarea({
  value,
  onChange,
  placeholder,
  rows = 3,
  autoFocus,
  className = ''
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  rows?: number
  autoFocus?: boolean
  className?: string
}) {
  const id = useId()
  const valRef = useRef(value)
  const cbRef = useRef(onChange)
  valRef.current = value
  cbRef.current = onChange
  const { open, bump, target } = useOsk()

  return (
    <textarea
      value={value}
      placeholder={placeholder}
      rows={rows}
      autoFocus={autoFocus}
      onFocus={(e) => {
        open({ id, get: () => valRef.current, set: (v) => cbRef.current(v) })
        e.target.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }}
      onClick={(e) => {
        if (useOsk.getState().target?.id !== id) {
          open({ id, get: () => valRef.current, set: (v) => cbRef.current(v) })
          e.currentTarget.scrollIntoView({ block: 'center', behavior: 'smooth' })
        }
      }}
      onBlur={() => {
        // keyboard keys preventDefault on mousedown, so blur means a real tap elsewhere
        window.setTimeout(() => useOsk.getState().closeIf(id), 150)
      }}
      onChange={(e) => {
        onChange(e.target.value)
        if (target?.id === id) bump()
      }}
      className={`w-full resize-none rounded-2xl border-2 border-line bg-card px-4 py-3 text-xl font-semibold leading-snug text-ink placeholder:text-ink-faint focus:border-ember focus:outline-none ${className}`}
    />
  )
}

const LAYOUTS_BASIC = {
  default: [
    'q w e r t y u i o p',
    'a s d f g h j k l',
    "{shift} z x c v b n m ' {bksp}",
    '{numbers} {space} {done}'
  ],
  shift: [
    'Q W E R T Y U I O P',
    'A S D F G H J K L',
    '{shift} Z X C V B N M ! {bksp}',
    '{numbers} {space} {done}'
  ],
  numbers: ['1 2 3 4 5 6 7 8 9 0', '- / : ; ( ) $ & @ "', '{shift} . , ? ! # % + {bksp}', '{abc} {space} {done}']
}

const LAYOUTS_WITH_MIC = {
  default: [
    'q w e r t y u i o p',
    'a s d f g h j k l',
    "{shift} z x c v b n m ' {bksp}",
    '{numbers} {mic} {space} {done}'
  ],
  shift: [
    'Q W E R T Y U I O P',
    'A S D F G H J K L',
    '{shift} Z X C V B N M ! {bksp}',
    '{numbers} {mic} {space} {done}'
  ],
  numbers: ['1 2 3 4 5 6 7 8 9 0', '- / : ; ( ) $ & @ "', '{shift} . , ? ! # % + {bksp}', '{abc} {mic} {space} {done}']
}

const MIC_SVG =
  '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-label="Voice input"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M9 21h6"/></svg>'

const STOP_SVG =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-label="Stop listening"><rect x="5" y="5" width="14" height="14" rx="3"/></svg>'

const BUSY_SVG =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-label="Transcribing"><circle cx="6" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="18" cy="12" r="2"/></svg>'

const BASE_DISPLAY = {
  '{bksp}': '⌫',
  '{shift}': '⇧',
  '{space}': ' ',
  '{done}': 'Done',
  '{numbers}': '123',
  '{abc}': 'ABC'
}

type SttState = 'idle' | 'listening' | 'transcribing'

function isOskField(el: HTMLElement | null): boolean {
  return !!el && (!!el.closest('.osl-osk-tray') || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')
}

/** Bottom-anchored on-screen keyboard, shown whenever an OskInput has focus. */
export function OskTray() {
  const { target, close, echo } = useOsk()
  const pushToast = useToasts((s) => s.push)
  const keyboardRef = useRef<{ setInput: (v: string) => void } | null>(null)
  const recorderRef = useRef<MicCaptureHandle | null>(null)
  const finishingRef = useRef(false)
  const [layout, setLayout] = useState<'default' | 'shift' | 'numbers'>('default')
  const [sttState, setSttState] = useState<SttState>('idle')
  const [level, setLevel] = useState(0)

  const { data: sttStatus, refetch: refetchSttStatus } = useQuery({
    queryKey: ['sttStatus'],
    queryFn: () => ipcInvoke('stt:getStatus', undefined),
    staleTime: 60_000,
    retry: false,
    refetchInterval: (query) => (query.state.data?.available ? false : 15_000)
  })
  const micAvailable = sttStatus?.available === true

  useEffect(() => {
    if (target && !sttStatus?.available) {
      void refetchSttStatus()
    }
  }, [target?.id, sttStatus?.available, refetchSttStatus])

  useEffect(() => {
    if (target) keyboardRef.current?.setInput(target.get())
    setLayout('default')
  }, [target?.id, echo, target])

  // Cancel any live recording whenever focus changes or the tray unmounts.
  useEffect(() => {
    return () => {
      recorderRef.current?.cancel()
      recorderRef.current = null
      finishingRef.current = false
      setSttState('idle')
      setLevel(0)
    }
  }, [target?.id])

  const cancelDictation = (): void => {
    recorderRef.current?.cancel()
    recorderRef.current = null
    finishingRef.current = false
    setSttState('idle')
    setLevel(0)
  }

  const finishDictation = async (): Promise<void> => {
    if (finishingRef.current) return
    const recorder = recorderRef.current
    const activeTarget = useOsk.getState().target
    if (!recorder || !activeTarget) {
      cancelDictation()
      return
    }
    finishingRef.current = true
    recorderRef.current = null
    const activeTargetId = activeTarget.id
    setSttState('transcribing')
    setLevel(0)

    try {
      const wavBase64 = await recorder.stop()
      const res = await ipcInvoke('stt:transcribe', { wavBase64 })
      const current = useOsk.getState().target
      if (!current || current.id !== activeTargetId) return
      if (res.text) {
        const next = appendDictatedText(current.get(), res.text)
        current.set(next)
        keyboardRef.current?.setInput(next)
        useOsk.getState().bump()
      } else {
        pushToast("Didn't catch any speech — try again")
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Speech-to-text failed'
      pushToast(msg)
      void refetchSttStatus()
    } finally {
      finishingRef.current = false
      setSttState('idle')
    }
  }

  const startDictation = async (): Promise<void> => {
    if (sttState !== 'idle' || !target) return
    try {
      const handle = await startMicCapture({
        onLevel: (v) => setLevel(v),
        onAutoStop: () => {
          void finishDictation()
        }
      })
      // If user dismissed keyboard while getUserMedia prompt/init was pending
      if (!useOsk.getState().target || useOsk.getState().target?.id !== target.id) {
        handle.cancel()
        return
      }
      recorderRef.current = handle
      setSttState('listening')
    } catch {
      pushToast('Could not access microphone')
      setSttState('idle')
      setLevel(0)
    }
  }

  // Any tap that is neither on the keyboard nor on a text input dismisses the
  // tray. Listen to `click` (not pointerdown): closing earlier would reflow the
  // dialog mid-gesture and the tap would land on the moved layout.
  // The pointerdown tracker must be always-on: the tray opens *during* the press
  // (on focus), so a listener attached only while open would miss that gesture.
  const downOnFieldRef = useRef(false)
  useEffect(() => {
    const onDown = (e: PointerEvent): void => {
      downOnFieldRef.current = isOskField(e.target as HTMLElement | null)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [])

  useEffect(() => {
    if (!target) return
    const onClick = (e: MouseEvent): void => {
      // a press that began on a field/keyboard may reflow the dialog, so the click
      // can land on another element; don't treat that as a tap-away
      if (downOnFieldRef.current || isOskField(e.target as HTMLElement | null)) return
      close()
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [target, close])

  if (!target) return null

  const display = {
    ...BASE_DISPLAY,
    '{mic}': sttState === 'listening' ? STOP_SVG : sttState === 'transcribing' ? BUSY_SVG : MIC_SVG
  }
  const buttonTheme = [
    { class: 'osl-row-mod', buttons: '{numbers} {abc}' },
    { class: 'osl-row-space', buttons: '{space}' },
    { class: 'osl-row-done', buttons: '{done}' },
    ...(micAvailable
      ? [
          {
            class: sttState === 'listening' ? 'osl-mic-key osl-mic-listening' : 'osl-mic-key',
            buttons: '{mic}'
          }
        ]
      : [])
  ]

  return (
    <div className="osl-osk-tray fixed inset-x-0 bottom-0 z-[60] border-t border-line bg-paper/95 px-3 pt-3 pb-4 shadow-float backdrop-blur-md">
      <div className="mx-auto max-w-4xl">
        {sttState !== 'idle' && (
          <div
            onMouseDown={(e) => e.preventDefault()}
            className="mb-2.5 flex items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-2 shadow-card"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={`h-3 w-3 shrink-0 rounded-full ${
                  sttState === 'listening' ? 'animate-pulse bg-red-500' : 'animate-pulse bg-ember'
                }`}
              />
              <span className="truncate text-sm font-extrabold text-ink">
                {sttState === 'listening' ? 'Listening… tap mic or Stop when done' : 'Transcribing…'}
              </span>
              {sttState === 'listening' && (
                <div className="flex h-5 items-center gap-1" aria-hidden="true">
                  {[0.35, 0.7, 1, 0.65, 0.4].map((weight, i) => {
                    const barH = Math.max(4, Math.min(20, Math.round(4 + level * 18 * weight)))
                    return (
                      <span
                        key={i}
                        className="w-1.5 rounded-full bg-ember transition-[height] duration-75"
                        style={{ height: `${barH}px` }}
                      />
                    )
                  })}
                </div>
              )}
            </div>
            {sttState === 'listening' && (
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={cancelDictation}
                  className="pressable rounded-xl bg-paper-deep px-3.5 py-1.5 text-sm font-extrabold text-ink-soft"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void finishDictation()}
                  className="pressable rounded-xl bg-ember px-4 py-1.5 text-sm font-extrabold text-white"
                >
                  Stop
                </button>
              </div>
            )}
          </div>
        )}
        <Keyboard
          keyboardRef={(r) => (keyboardRef.current = r)}
          theme="hg-theme-default osl-keyboard"
          layout={micAvailable ? LAYOUTS_WITH_MIC : LAYOUTS_BASIC}
          layoutName={layout}
          display={display}
          buttonTheme={buttonTheme}
          preventMouseDownDefault
          stopMouseDownPropagation
          onChange={(input: string) => target.set(input)}
          onKeyPress={(button: string) => {
            if (button === '{shift}') setLayout((l) => (l === 'shift' ? 'default' : 'shift'))
            else if (button === '{numbers}') setLayout('numbers')
            else if (button === '{abc}') setLayout('default')
            else if (button === '{mic}') {
              if (sttState === 'idle') void startDictation()
              else if (sttState === 'listening') void finishDictation()
            } else if (button === '{done}') {
              cancelDictation()
              ;(document.activeElement as HTMLElement | null)?.blur()
              close()
            } else if (layout === 'shift') setLayout('default')
          }}
        />
      </div>
    </div>
  )
}
