import { describe, expect, it } from 'vitest'
import type { ScreensaverPhotoMeta } from '../../src/shared/types'
import {
  buildScreensaverDeck,
  classifyPhotoOrientation,
  MOSAIC_MIN_PHOTOS
} from '../../src/shared/screensaverSlides'

function makePhoto(id: string, width: number, height: number): ScreensaverPhotoMeta {
  return { url: `osl-photo://photos/${id}.jpg`, width, height }
}

function makeMixedPhotos(portraits: number, wides: number, squareish = 0): ScreensaverPhotoMeta[] {
  const out: ScreensaverPhotoMeta[] = []
  for (let i = 0; i < portraits; i++) out.push(makePhoto(`p${i}`, 900, 1200))
  for (let i = 0; i < wides; i++) out.push(makePhoto(`w${i}`, 1920, 1080))
  for (let i = 0; i < squareish; i++) out.push(makePhoto(`s${i}`, 1200, 1000))
  return out
}

function flattenedUrls(deck: ReturnType<typeof buildScreensaverDeck>): string[] {
  return deck.flatMap((s) => s.photos.map((p) => p.url))
}

describe('classifyPhotoOrientation', () => {
  it('classifies portrait, squareish, wide, and unknown dimensions', () => {
    expect(classifyPhotoOrientation(makePhoto('a', 900, 1200))).toBe('portrait')
    expect(classifyPhotoOrientation(makePhoto('b', 1000, 1000))).toBe('squareish')
    expect(classifyPhotoOrientation(makePhoto('c', 1200, 900))).toBe('squareish')
    expect(classifyPhotoOrientation(makePhoto('d', 1920, 1080))).toBe('wide')
    expect(classifyPhotoOrientation(makePhoto('e', 0, 0))).toBe('wide')
  })
})

describe('buildScreensaverDeck', () => {
  it('handles empty and single-photo collections', () => {
    expect(buildScreensaverDeck([])).toEqual([])

    const singlePortrait = buildScreensaverDeck([makePhoto('solo', 900, 1200)], { seed: 1 })
    expect(singlePortrait).toHaveLength(1)
    expect(singlePortrait[0]!.kind).toBe('ambientBlur')

    const singleWide = buildScreensaverDeck([makePhoto('wide', 1920, 1080)], { seed: 1 })
    expect(singleWide).toHaveLength(1)
    expect(singleWide[0]!.kind).toBe('full')
  })

  it('pairs even portraits into gallery diptychs and keeps odd portrait as ambientBlur', () => {
    const photos = makeMixedPhotos(5, 3, 2)
    const deck = buildScreensaverDeck(photos, { seed: 42 })

    expect(deck.filter((s) => s.kind === 'galleryDiptych')).toHaveLength(2)
    expect(deck.filter((s) => s.kind === 'ambientBlur')).toHaveLength(3) // 1 odd portrait + 2 squareish
    expect(deck.filter((s) => s.kind === 'full')).toHaveLength(3)
    expect(deck.filter((s) => s.kind === 'mosaic')).toHaveLength(0)

    const urls = flattenedUrls(deck).sort()
    expect(urls).toEqual(photos.map((p) => p.url).sort())
  })

  it('strictly disables mosaics below 50 photos', () => {
    expect(MOSAIC_MIN_PHOTOS).toBe(50)
    const photos = makeMixedPhotos(24, 20, 5) // 49 total
    const deck = buildScreensaverDeck(photos, { seed: 99 })

    expect(deck.some((s) => s.kind === 'mosaic')).toBe(false)
    expect(flattenedUrls(deck).sort()).toEqual(photos.map((p) => p.url).sort())
  })

  it('enables and cycles all 3 mosaic variants when >= 50 photos with matching orientations', () => {
    const photos = makeMixedPhotos(28, 26, 6) // 60 total
    const deck = buildScreensaverDeck(photos, { seed: 7 })
    const mosaics = deck.filter((s) => s.kind === 'mosaic')

    expect(mosaics.length).toBeGreaterThanOrEqual(3)
    const variants = new Set(mosaics.map((m) => m.variant))
    expect(variants.has('portrait-left')).toBe(true)
    expect(variants.has('portrait-right')).toBe(true)
    expect(variants.has('portrait-triptych')).toBe(true)

    for (const m of mosaics) {
      if (m.variant === 'portrait-triptych') {
        expect(m.photos.map(classifyPhotoOrientation)).toEqual(['portrait', 'portrait', 'portrait'])
      } else {
        expect(m.photos.map(classifyPhotoOrientation)).toEqual(['portrait', 'wide', 'wide'])
      }
    }

    // Every input photo appears exactly once
    const urls = flattenedUrls(deck)
    expect(urls).toHaveLength(photos.length)
    expect(new Set(urls)).toEqual(new Set(photos.map((p) => p.url)))
  })
})
