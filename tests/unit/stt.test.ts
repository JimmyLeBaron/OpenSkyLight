import { describe, expect, it, vi } from 'vitest'
import { appendDictatedText, cleanTranscript, downsampleTo16k, encodePcm16Wav, STT_SAMPLE_RATE } from '../../src/shared/stt'
import { createSttService } from '../../src/main/services/sttService'

describe('stt pure helpers', () => {
  it('downsamples 48 kHz mono audio cleanly to 16 kHz and passes 16 kHz through', () => {
    const src48 = new Float32Array([0.3, 0.3, 0.3, -0.6, -0.6, -0.6, 0.0, 0.3, 0.6])
    const down = downsampleTo16k(src48, 48000)
    expect(down.length).toBe(3)
    expect(down[0]).toBeCloseTo(0.3, 5)
    expect(down[1]).toBeCloseTo(-0.6, 5)
    expect(down[2]).toBeCloseTo(0.3, 5)

    const src16 = new Float32Array([0.1, -0.2, 0.5])
    const same = downsampleTo16k(src16, STT_SAMPLE_RATE)
    expect(same).not.toBe(src16)
    expect(Array.from(same)).toEqual(Array.from(src16))
  })

  it('encodes valid 44-byte RIFF/WAVE PCM16 mono headers and sample bytes', () => {
    const samples = new Float32Array([0, 1, -1, 0.5])
    const wav = encodePcm16Wav(samples, 16000)
    expect(wav.byteLength).toBe(44 + samples.length * 2)

    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
    const ascii = (start: number, len: number) => String.fromCharCode(...wav.subarray(start, start + len))
    expect(ascii(0, 4)).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(36 + samples.length * 2)
    expect(ascii(8, 4)).toBe('WAVE')
    expect(ascii(12, 4)).toBe('fmt ')
    expect(view.getUint16(20, true)).toBe(1) // PCM
    expect(view.getUint16(22, true)).toBe(1) // mono
    expect(view.getUint32(24, true)).toBe(16000)
    expect(view.getUint16(34, true)).toBe(16)
    expect(ascii(36, 4)).toBe('data')
    expect(view.getUint32(40, true)).toBe(samples.length * 2)

    expect(view.getInt16(44, true)).toBe(0)
    expect(view.getInt16(46, true)).toBe(32767)
    expect(view.getInt16(48, true)).toBe(-32768)
  })

  it('strips non-speech artifacts and normalizes whitespace', () => {
    expect(cleanTranscript('  [BLANK_AUDIO]  ')).toBe('')
    expect(cleanTranscript('[MUSIC] Buy milk (silence)   and eggs! ')).toBe('Buy milk and eggs!')
    expect(cleanTranscript('  Doctor appointment at 3:30 PM.  ')).toBe('Doctor appointment at 3:30 PM.')
  })

  it('appends dictated text with natural spacing', () => {
    expect(appendDictatedText('', '  Milk and eggs ')).toBe('Milk and eggs')
    expect(appendDictatedText('Buy', 'milk')).toBe('Buy milk')
    expect(appendDictatedText('Buy ', 'milk')).toBe('Buy milk')
    expect(appendDictatedText('Buy milk', '   ')).toBe('Buy milk')
  })
})

describe('createSttService', () => {
  it('reports status availability from /health and handles unreachable server', async () => {
    const okFetch = vi.fn(async () => new Response('{"status":"ok"}', { status: 200 })) as unknown as typeof fetch
    const svcOk = createSttService({ baseUrl: 'http://127.0.0.1:8178', fetchFn: okFetch })
    expect(await svcOk.getStatus()).toEqual({ available: true })

    const failFetch = vi.fn(async () => {
      throw new Error('ECONNREFUSED')
    }) as unknown as typeof fetch
    const svcDown = createSttService({ baseUrl: 'http://127.0.0.1:8178', fetchFn: failFetch })
    expect(await svcDown.getStatus()).toEqual({ available: false })
  })

  it('posts multipart audio to /inference and cleans transcript', async () => {
    let seenUrl = ''
    let seenFileName = ''
    const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      seenUrl = String(input)
      const body = init?.body as FormData
      const file = body.get('file') as unknown as { name: string }
      seenFileName = file.name
      return new Response(JSON.stringify({ text: '  [BLANK_AUDIO] Pick up groceries tonight. ' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    }) as unknown as typeof fetch

    const svc = createSttService({ baseUrl: 'http://127.0.0.1:8178/', fetchFn })
    const wav = encodePcm16Wav(new Float32Array(160), 16000)
    const wavBase64 = Buffer.from(wav).toString('base64')
    const result = await svc.transcribe(wavBase64)

    expect(seenUrl).toBe('http://127.0.0.1:8178/inference')
    expect(seenFileName).toBe('dictation.wav')
    expect(result).toEqual({ text: 'Pick up groceries tonight.' })
  })

  it('rejects empty/too-small audio and surfaces server errors cleanly', async () => {
    const fetchFn = vi.fn(async () => new Response('boom', { status: 500 })) as unknown as typeof fetch
    const svc = createSttService({ baseUrl: 'http://127.0.0.1:8178', fetchFn })

    await expect(svc.transcribe('')).rejects.toThrow(/empty/i)
    await expect(svc.transcribe(Buffer.from('tiny').toString('base64'))).rejects.toThrow(/invalid/i)

    const wavBase64 = Buffer.from(encodePcm16Wav(new Float32Array(64), 16000)).toString('base64')
    await expect(svc.transcribe(wavBase64)).rejects.toThrow(/500/)
  })
})
