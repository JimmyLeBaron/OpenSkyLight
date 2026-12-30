/**
 * Pure speech-to-text audio & transcript helpers shared between renderer,
 * main process, and unit tests. No DOM, no Electron dependencies.
 */

export const STT_SAMPLE_RATE = 16000

/**
 * Downsample mono Float32 PCM audio to 16 kHz. Uses box-filter averaging when
 * downsampling (`inputRate > targetRate`) to avoid aliasing, and linear
 * interpolation when upsampling. Returns a copy when already at target rate.
 */
export function downsampleTo16k(input: Float32Array, inputRate: number): Float32Array {
  if (input.length === 0) return new Float32Array(0)
  if (inputRate <= 0 || !Number.isFinite(inputRate)) {
    throw new Error(`Invalid input sample rate: ${inputRate}`)
  }
  if (inputRate === STT_SAMPLE_RATE) {
    return new Float32Array(input)
  }

  const ratio = inputRate / STT_SAMPLE_RATE
  const outLength = Math.max(1, Math.round(input.length / ratio))
  const out = new Float32Array(outLength)

  if (inputRate > STT_SAMPLE_RATE) {
    for (let i = 0; i < outLength; i++) {
      const start = Math.floor(i * ratio)
      const end = Math.min(input.length, Math.floor((i + 1) * ratio))
      if (end <= start) {
        out[i] = input[Math.min(start, input.length - 1)]!
        continue
      }
      let sum = 0
      for (let j = start; j < end; j++) sum += input[j]!
      out[i] = sum / (end - start)
    }
    return out
  }

  // Upsample fallback via linear interpolation
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio
    const idx = Math.floor(pos)
    const frac = pos - idx
    const a = input[Math.min(idx, input.length - 1)]!
    const b = input[Math.min(idx + 1, input.length - 1)]!
    out[i] = a + (b - a) * frac
  }
  return out
}

/**
 * Encode mono Float32 PCM samples (`[-1, 1]`) as a standard 44-byte RIFF/WAVE
 * signed 16-bit little-endian PCM file.
 */
export function encodePcm16Wav(samples: Float32Array, sampleRate = STT_SAMPLE_RATE): Uint8Array {
  const dataBytes = samples.length * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)

  const writeAscii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i))
    }
  }

  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format (uncompressed)
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // byte rate (sampleRate * channels * bytesPerSample)
  view.setUint16(32, 2, true) // block align (channels * bytesPerSample)
  view.setUint16(34, 16, true) // bits per sample
  writeAscii(36, 'data')
  view.setUint32(40, dataBytes, true)

  let offset = 44
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!))
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
    offset += 2
  }

  return new Uint8Array(buffer)
}

const ARTIFACT_RE = /\[[^\]]*\]|\(\s*(?:silence|music|clicking|applause|laughter|inaudible|blank audio|no speech|sigh|cough|breathing|static|noise|background noise)\s*\)/gi

/**
 * Strip Whisper non-speech bracket/paren artifacts (e.g. `[BLANK_AUDIO]`,
 * `[MUSIC]`, `(silence)`) and normalize whitespace.
 */
export function cleanTranscript(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(ARTIFACT_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Append dictated text to an existing input value with natural spacing.
 */
export function appendDictatedText(existing: string, spoken: string): string {
  const clean = spoken.trim()
  if (!clean) return existing
  if (existing.length === 0) return clean
  if (/\s$/.test(existing)) return existing + clean
  return `${existing} ${clean}`
}
