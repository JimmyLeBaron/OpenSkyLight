import { useEffect, useRef, useState } from 'react'
import { PERSON_COLORS, type GratitudeLeafKind } from '@shared/types'
import { useGratitudeMutations, usePeople } from '../../api/hooks'
import { BigButton, Dialog, FieldLabel, SegmentedControl } from '../../components/ui'
import { OskInput, OskTextarea } from '../../components/Osk'

const DRAW_COLORS = [
  '#34302A',
  '#E5484D',
  '#F76B15',
  '#FFB224',
  '#46A758',
  '#12A594',
  '#0091FF',
  '#6E56CF',
  '#D6409F',
  '#8B5A2B'
]

const BRUSH_SIZES = [
  { label: 'Fine', size: 5 },
  { label: 'Medium', size: 12 },
  { label: 'Thick', size: 24 }
]

const MAX_VOICE_MS = 30_000

export function LeafComposerDialog({
  open,
  year,
  onClose
}: {
  open: boolean
  year: number
  onClose: () => void
}) {
  const { data: people = [] } = usePeople()
  const mut = useGratitudeMutations()

  const [kind, setKind] = useState<GratitudeLeafKind>('text')
  const [selectedPersonId, setSelectedPersonId] = useState<string | 'guest' | null>(null)
  const [guestName, setGuestName] = useState('')
  const [guestColor, setGuestColor] = useState<string>(PERSON_COLORS[2])

  const [textBody, setTextBody] = useState('')
  const [caption, setCaption] = useState('')
  const [error, setError] = useState<string | null>(null)

  // Drawing canvas state
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const historyRef = useRef<ImageData[]>([])
  const drawingRef = useRef(false)
  const lastPtRef = useRef<{ x: number; y: number } | null>(null)
  const [brushColor, setBrushColor] = useState(DRAW_COLORS[6])
  const [brushSize, setBrushSize] = useState(12)
  const [eraser, setEraser] = useState(false)
  const [hasDrawing, setHasDrawing] = useState(false)

  // Voice recording state
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const rafRef = useRef<number | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const startedAtRef = useRef<number>(0)
  const timerRef = useRef<number | null>(null)

  const [recording, setRecording] = useState(false)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [levels, setLevels] = useState<number[]>(Array(16).fill(0.1))
  const [audioDataUrl, setAudioDataUrl] = useState<string | null>(null)
  const [audioDurationMs, setAudioDurationMs] = useState<number | null>(null)
  const [micError, setMicError] = useState<string | null>(null)

  // Default author to first person (or Guest if no people exist)
  useEffect(() => {
    if (!open) return
    if (selectedPersonId === null) {
      setSelectedPersonId(people.length > 0 ? people[0].id : 'guest')
    }
  }, [open, people, selectedPersonId])

  // Initialize white canvas when entering Draw tab
  useEffect(() => {
    if (!open || kind !== 'drawing') return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    if (historyRef.current.length === 0 && !hasDrawing) {
      ctx.fillStyle = '#FFFDF8'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
  }, [open, kind, hasDrawing])

  const cleanupMic = (): void => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current)
    timerRef.current = null
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop()
      } catch {
        // ignore
      }
    }
    recorderRef.current = null
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop()
      streamRef.current = null
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined)
      audioCtxRef.current = null
    }
    setRecording(false)
  }

  useEffect(() => {
    if (!open) cleanupMic()
    return () => cleanupMic()
  }, [open])

  const resetAndClose = (): void => {
    cleanupMic()
    setTextBody('')
    setCaption('')
    setError(null)
    setMicError(null)
    setAudioDataUrl(null)
    setAudioDurationMs(null)
    setElapsedMs(0)
    setHasDrawing(false)
    historyRef.current = []
    onClose()
  }

  const getAuthor = (): { memberId: string | null; name: string; color: string } | null => {
    if (selectedPersonId === 'guest' || !selectedPersonId) {
      const name = guestName.trim()
      if (!name) return null
      return { memberId: null, name, color: guestColor }
    }
    const person = people.find((p) => p.id === selectedPersonId)
    if (!person) return null
    return { memberId: person.id, name: person.name, color: person.color }
  }

  // ---- Canvas handlers ----
  const getCanvasPt = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height
    }
  }

  const startStroke = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    canvas.setPointerCapture(e.pointerId)
    historyRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height))
    if (historyRef.current.length > 20) historyRef.current.shift()
    const pt = getCanvasPt(e)
    drawingRef.current = true
    lastPtRef.current = pt
    ctx.beginPath()
    ctx.arc(pt.x, pt.y, (eraser ? brushSize * 2 : brushSize) / 2, 0, Math.PI * 2)
    ctx.fillStyle = eraser ? '#FFFDF8' : brushColor
    ctx.fill()
    setHasDrawing(true)
  }

  const moveStroke = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    if (!drawingRef.current || !lastPtRef.current) return
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    const pt = getCanvasPt(e)
    ctx.beginPath()
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y)
    ctx.lineTo(pt.x, pt.y)
    ctx.strokeStyle = eraser ? '#FFFDF8' : brushColor
    ctx.lineWidth = eraser ? brushSize * 2 : brushSize
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
    lastPtRef.current = pt
  }

  const endStroke = (): void => {
    drawingRef.current = false
    lastPtRef.current = null
  }

  const undoCanvas = (): void => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || historyRef.current.length === 0) return
    const prev = historyRef.current.pop()!
    ctx.putImageData(prev, 0, 0)
  }

  const clearCanvas = (): void => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    historyRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height))
    ctx.fillStyle = '#FFFDF8'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    setHasDrawing(false)
  }

  // ---- Voice handlers ----
  const stopRecording = (): void => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current)
    timerRef.current = null
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
    setRecording(false)
  }

  const startRecording = async (): Promise<void> => {
    setMicError(null)
    setAudioDataUrl(null)
    setAudioDurationMs(null)
    setElapsedMs(0)

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone is not available on this device.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
          ? 'audio/ogg;codecs=opus'
          : ''
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      recorderRef.current = recorder
      chunksRef.current = []
      startedAtRef.current = Date.now()

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data)
      }
      recorder.onstop = () => {
        const dur = Math.min(MAX_VOICE_MS, Date.now() - startedAtRef.current)
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        const reader = new FileReader()
        reader.onloadend = () => {
          if (typeof reader.result === 'string') {
            setAudioDataUrl(reader.result)
            setAudioDurationMs(dur)
          }
        }
        reader.readAsDataURL(blob)
        for (const t of stream.getTracks()) t.stop()
        streamRef.current = null
        if (audioCtxRef.current) {
          void audioCtxRef.current.close().catch(() => undefined)
          audioCtxRef.current = null
        }
      }

      // Live level meter bars
      try {
        const ctx = new AudioContext()
        audioCtxRef.current = ctx
        const src = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 64
        src.connect(analyser)
        const bins = new Uint8Array(analyser.frequencyBinCount)
        const tick = (): void => {
          analyser.getByteFrequencyData(bins)
          const next = Array.from({ length: 16 }, (_, i) => {
            const val = bins[i] ?? 0
            return Math.max(0.1, val / 255)
          })
          setLevels(next)
          rafRef.current = requestAnimationFrame(tick)
        }
        rafRef.current = requestAnimationFrame(tick)
      } catch {
        // level meter is decorative; recording still works without it
      }

      recorder.start(250)
      setRecording(true)
      timerRef.current = window.setInterval(() => {
        const ms = Date.now() - startedAtRef.current
        setElapsedMs(Math.min(MAX_VOICE_MS, ms))
        if (ms >= MAX_VOICE_MS) stopRecording()
      }, 100)
    } catch (err) {
      setMicError(err instanceof Error ? err.message : 'Could not access microphone')
    }
  }

  const submit = (): void => {
    setError(null)
    const author = getAuthor()
    if (!author) {
      setError('Pick a family member or enter a guest name.')
      return
    }

    if (kind === 'text') {
      if (!textBody.trim()) {
        setError('Write something you are grateful for.')
        return
      }
      mut.createLeaf.mutate(
        {
          year,
          authorMemberId: author.memberId,
          authorName: author.name,
          authorColor: author.color,
          kind: 'text',
          textBody: textBody.trim()
        },
        { onSuccess: resetAndClose, onError: (e) => setError(e.message) }
      )
      return
    }

    if (kind === 'drawing') {
      const canvas = canvasRef.current
      if (!canvas || !hasDrawing) {
        setError('Draw a picture first!')
        return
      }
      const dataUrl = canvas.toDataURL('image/png')
      mut.createLeaf.mutate(
        {
          year,
          authorMemberId: author.memberId,
          authorName: author.name,
          authorColor: author.color,
          kind: 'drawing',
          caption: caption.trim() || null,
          mediaDataUrl: dataUrl
        },
        { onSuccess: resetAndClose, onError: (e) => setError(e.message) }
      )
      return
    }

    if (!audioDataUrl) {
      setError('Record a voice message first.')
      return
    }
    mut.createLeaf.mutate(
      {
        year,
        authorMemberId: author.memberId,
        authorName: author.name,
        authorColor: author.color,
        kind: 'voice',
        caption: caption.trim() || null,
        mediaDataUrl: audioDataUrl,
        durationMs: audioDurationMs ?? elapsedMs
      },
      { onSuccess: resetAndClose, onError: (e) => setError(e.message) }
    )
  }

  const remainingSec = Math.max(0, Math.ceil((MAX_VOICE_MS - elapsedMs) / 1000))

  return (
    <Dialog open={open} onClose={resetAndClose} title={`Add a ${year} Gratitude Leaf`} size="xl">
      <div className="flex w-full flex-col gap-3.5">
        {/* Author selection + format tabs */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <FieldLabel>Who is sharing?</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {people.map((person) => {
                const active = selectedPersonId === person.id
                return (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => setSelectedPersonId(person.id)}
                    className={`pressable flex items-center gap-2 rounded-full border-2 px-4 py-2 text-base font-extrabold ${
                      active ? 'border-ink bg-ink text-card' : 'border-line bg-paper-deep/40 text-ink-soft'
                    }`}
                  >
                    <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: person.color }} />
                    {person.name}
                  </button>
                )
              })}
              <button
                type="button"
                onClick={() => setSelectedPersonId('guest')}
                className={`pressable flex items-center gap-2 rounded-full border-2 px-4 py-2 text-base font-extrabold ${
                  selectedPersonId === 'guest'
                    ? 'border-ink bg-ink text-card'
                    : 'border-line bg-paper-deep/40 text-ink-soft'
                }`}
              >
                <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: guestColor }} />
                Guest
              </button>
            </div>
          </div>

          <SegmentedControl
            value={kind}
            onChange={(next) => {
              setError(null)
              if (kind === 'voice' && next !== 'voice') cleanupMic()
              setKind(next)
            }}
            options={[
              { value: 'text', label: 'Message' },
              { value: 'drawing', label: 'Draw' },
              { value: 'voice', label: 'Voice (30s)' }
            ]}
          />
        </div>

        {selectedPersonId === 'guest' && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-paper-deep/40 p-3">
            <div className="min-w-44 flex-1">
              <OskInput value={guestName} onChange={setGuestName} placeholder="Guest name (e.g. Grandma)" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PERSON_COLORS.slice(0, 6).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setGuestColor(c)}
                  className={`h-8 w-8 rounded-full ${guestColor === c ? 'ring-3 ring-ink ring-offset-1' : ''}`}
                  style={{ backgroundColor: c }}
                  aria-label={`Color ${c}`}
                />
              ))}
            </div>
          </div>
        )}

        {/* Format body */}
        {kind === 'text' && (
          <div className="flex flex-col gap-2">
            <FieldLabel>What are you grateful for?</FieldLabel>
            <OskTextarea
              rows={4}
              value={textBody}
              onChange={setTextBody}
              placeholder="Write something you're thankful for…"
            />
          </div>
        )}

        {kind === 'drawing' && (
          <div className="flex flex-col gap-2.5">
            <div
              className="mx-auto w-full overflow-hidden rounded-2xl border-2 border-line bg-[#FFFDF8] shadow-inner"
              style={{ maxWidth: 'min(100%, calc((92vh - 420px) * 16 / 9))' }}
            >
              <canvas
                ref={canvasRef}
                width={960}
                height={540}
                style={{ touchAction: 'none' }}
                onPointerDown={startStroke}
                onPointerMove={moveStroke}
                onPointerUp={endStroke}
                onPointerCancel={endStroke}
                className="block aspect-[16/9] w-full cursor-crosshair"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                {DRAW_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setEraser(false)
                      setBrushColor(c)
                    }}
                    className={`pressable h-9 w-9 shrink-0 rounded-full border border-black/10 ${
                      !eraser && brushColor === c ? 'ring-3 ring-ink ring-offset-2 ring-offset-card' : ''
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Paint color ${c}`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                {BRUSH_SIZES.map((b) => (
                  <button
                    key={b.label}
                    type="button"
                    onClick={() => setBrushSize(b.size)}
                    className={`pressable flex h-10 w-10 items-center justify-center rounded-full border-2 ${
                      brushSize === b.size ? 'border-ink bg-paper-deep' : 'border-line bg-card'
                    }`}
                    aria-label={`${b.label} brush`}
                  >
                    <span
                      className="rounded-full bg-ink"
                      style={{ width: Math.min(22, Math.round(b.size * 0.75) + 4), height: Math.min(22, Math.round(b.size * 0.75) + 4) }}
                    />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setEraser((v) => !v)}
                  className={`pressable rounded-xl border-2 px-3.5 py-2 text-sm font-extrabold ${
                    eraser ? 'border-ink bg-ink text-card' : 'border-line bg-card text-ink-soft'
                  }`}
                >
                  Eraser
                </button>
                <button
                  type="button"
                  onClick={undoCanvas}
                  className="pressable rounded-xl border-2 border-line bg-card px-3.5 py-2 text-sm font-extrabold text-ink-soft"
                >
                  Undo
                </button>
                <button
                  type="button"
                  onClick={clearCanvas}
                  className="pressable rounded-xl border-2 border-line bg-card px-3.5 py-2 text-sm font-extrabold text-ink-soft"
                >
                  Clear
                </button>
              </div>
            </div>

            <OskTextarea
              rows={3}
              value={caption}
              onChange={setCaption}
              placeholder="Write a caption for this drawing (optional)…"
            />
          </div>
        )}

        {kind === 'voice' && (
          <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/45 p-4">
            <div className="flex h-16 items-end justify-center gap-1.5">
              {levels.map((lvl, i) => (
                <span
                  key={i}
                  className={`w-2.5 rounded-full transition-all duration-75 ${recording ? 'bg-ember' : 'bg-ink-faint/35'}`}
                  style={{ height: `${Math.round(recording ? lvl * 56 + 6 : 8)}px` }}
                />
              ))}
            </div>

            <div className="flex flex-col items-center gap-2">
              <span className="font-display text-2xl font-semibold tabular-nums text-ink">
                {recording
                  ? `Recording… ${remainingSec}s left`
                  : audioDataUrl
                    ? `Recorded (${Math.max(1, Math.round((audioDurationMs ?? 0) / 1000))}s)`
                    : 'Ready — up to 30 seconds'}
              </span>

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {recording ? (
                  <BigButton onClick={stopRecording}>Stop Recording</BigButton>
                ) : (
                  <BigButton onClick={() => void startRecording()}>
                    {audioDataUrl ? 'Re-record' : 'Start Recording'}
                  </BigButton>
                )}
              </div>
            </div>

            {audioDataUrl && !recording && (
              <audio controls src={audioDataUrl} className="w-full" />
            )}

            {micError && <p className="text-center text-sm font-bold text-ember-deep">{micError}</p>}

            <OskTextarea
              rows={3}
              value={caption}
              onChange={setCaption}
              placeholder="Optional caption for this voice note…"
            />
          </div>
        )}

        {error && <p className="text-base font-bold text-ember-deep">{error}</p>}

        <div className="flex gap-2 pt-1">
          <BigButton variant="ghost" className="flex-1" onClick={resetAndClose}>
            Cancel
          </BigButton>
          <BigButton
            className="flex-1"
            onClick={submit}
            disabled={mut.createLeaf.isPending || recording}
          >
            {mut.createLeaf.isPending ? 'Saving…' : 'Add to Tree'}
          </BigButton>
        </div>
      </div>
    </Dialog>
  )
}
