import { cleanTranscript } from '@shared/stt'
import { AppError } from './errors'

const MAX_WAV_BYTES = 6 * 1024 * 1024
const DEFAULT_STT_URL = 'http://127.0.0.1:8178'

export function createSttService(deps?: { baseUrl?: string; fetchFn?: typeof fetch }) {
  const fetchFn = deps?.fetchFn ?? fetch
  const baseUrl = (deps?.baseUrl ?? process.env.OSL_STT_URL ?? DEFAULT_STT_URL).replace(/\/+$/, '')

  async function getStatus(): Promise<{ available: boolean }> {
    try {
      const res = await fetchFn(`${baseUrl}/health`, { signal: AbortSignal.timeout(1000) })
      if (res.ok) return { available: true }
      if (res.status === 404) {
        const root = await fetchFn(`${baseUrl}/`, { signal: AbortSignal.timeout(1000) })
        return { available: root.ok }
      }
      return { available: false }
    } catch {
      return { available: false }
    }
  }

  async function transcribe(wavBase64: string): Promise<{ text: string }> {
    const trimmed = wavBase64.trim()
    if (!trimmed) {
      throw new AppError('INVALID_INPUT', 'Audio recording is empty')
    }
    const buf = Buffer.from(trimmed, 'base64')
    if (buf.length < 44 || buf.length > MAX_WAV_BYTES) {
      throw new AppError('INVALID_INPUT', 'Audio recording size is invalid')
    }

    const form = new FormData()
    form.append('file', new Blob([buf], { type: 'audio/wav' }), 'dictation.wav')
    form.append('response_format', 'json')
    form.append('temperature', '0.0')

    let res: Response
    try {
      res = await fetchFn(`${baseUrl}/inference`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(25_000)
      })
    } catch {
      throw new AppError('NETWORK', 'Local speech-to-text server unavailable')
    }

    if (!res.ok) {
      throw new AppError('NETWORK', `Local speech-to-text server error (${res.status})`)
    }

    let payload: { text?: unknown }
    try {
      payload = (await res.json()) as { text?: unknown }
    } catch {
      throw new AppError('REMOTE_ERROR', 'Invalid response from speech-to-text server')
    }

    const rawText = typeof payload.text === 'string' ? payload.text : ''
    return { text: cleanTranscript(rawText) }
  }

  return { getStatus, transcribe }
}

export type SttService = ReturnType<typeof createSttService>
