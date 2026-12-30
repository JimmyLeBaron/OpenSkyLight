import { downsampleTo16k, encodePcm16Wav } from '@shared/stt'

export interface MicCaptureHandle {
  stop: () => Promise<string>
  cancel: () => void
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
}

/**
 * Record mono microphone audio via Web Audio API, downsample to 16 kHz PCM16
 * WAV, and return it base64-encoded. Uses a silent GainNode(0) sink so audio
 * never loops back through kiosk speakers.
 */
export async function startMicCapture(opts: {
  onLevel?: (level: number) => void
  onAutoStop?: () => void
  maxMs?: number
  silenceMs?: number
}): Promise<MicCaptureHandle> {
  const maxMs = opts.maxMs ?? 30_000
  const silenceMs = opts.silenceMs ?? 2_200

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  })

  const ctx = new AudioContext()
  if (ctx.state === 'suspended') {
    await ctx.resume()
  }

  const source = ctx.createMediaStreamSource(stream)
  const processor = ctx.createScriptProcessor(4096, 1, 1)
  const sink = ctx.createGain()
  sink.gain.value = 0

  const chunks: Float32Array[] = []
  let totalSamples = 0
  let closed = false
  let autoStopped = false
  let heardSpeech = false
  let silentSinceMs: number | null = null

  const triggerAutoStop = (): void => {
    if (closed || autoStopped) return
    autoStopped = true
    opts.onAutoStop?.()
  }

  const maxTimer = window.setTimeout(triggerAutoStop, maxMs)

  processor.onaudioprocess = (event: AudioProcessingEvent): void => {
    if (closed) return
    const input = event.inputBuffer.getChannelData(0)
    const copy = new Float32Array(input.length)
    copy.set(input)
    chunks.push(copy)
    totalSamples += copy.length

    let sumSq = 0
    for (let i = 0; i < copy.length; i++) {
      const s = copy[i]!
      sumSq += s * s
    }
    const rms = Math.sqrt(sumSq / Math.max(1, copy.length))
    opts.onLevel?.(Math.min(1, rms * 10))

    if (rms > 0.015) {
      heardSpeech = true
      silentSinceMs = null
    } else if (heardSpeech && rms < 0.01) {
      const now = performance.now()
      if (silentSinceMs === null) silentSinceMs = now
      else if (now - silentSinceMs >= silenceMs) triggerAutoStop()
    }
  }

  source.connect(processor)
  processor.connect(sink)
  sink.connect(ctx.destination)

  const cleanup = (): void => {
    if (closed) return
    closed = true
    window.clearTimeout(maxTimer)
    processor.onaudioprocess = null
    try {
      source.disconnect()
      processor.disconnect()
      sink.disconnect()
    } catch {
      // ignore disconnect errors during teardown
    }
    for (const track of stream.getTracks()) {
      track.stop()
    }
    void ctx.close().catch(() => {})
  }

  return {
    async stop(): Promise<string> {
      const sampleRate = ctx.sampleRate
      cleanup()
      const merged = new Float32Array(totalSamples)
      let offset = 0
      for (const chunk of chunks) {
        merged.set(chunk, offset)
        offset += chunk.length
      }
      chunks.length = 0
      const downsampled = downsampleTo16k(merged, sampleRate)
      const wav = encodePcm16Wav(downsampled, 16000)
      return uint8ToBase64(wav)
    },
    cancel(): void {
      cleanup()
      chunks.length = 0
    }
  }
}
