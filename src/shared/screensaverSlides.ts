import type { ScreensaverPhotoMeta } from './types'

export const MOSAIC_MIN_PHOTOS = 50

export type PhotoOrientation = 'portrait' | 'squareish' | 'wide'

export type MosaicVariant = 'portrait-left' | 'portrait-right' | 'portrait-triptych'

const MOSAIC_VARIANTS: readonly MosaicVariant[] = ['portrait-left', 'portrait-right', 'portrait-triptych']

export type ScreensaverSlide =
  | { kind: 'full'; key: string; photos: [ScreensaverPhotoMeta] }
  | { kind: 'ambientBlur'; key: string; photos: [ScreensaverPhotoMeta] }
  | { kind: 'galleryDiptych'; key: string; photos: [ScreensaverPhotoMeta, ScreensaverPhotoMeta] }
  | {
      kind: 'mosaic'
      variant: MosaicVariant
      key: string
      photos: [ScreensaverPhotoMeta, ScreensaverPhotoMeta, ScreensaverPhotoMeta]
    }

export function classifyPhotoOrientation(photo: ScreensaverPhotoMeta): PhotoOrientation {
  if (photo.width <= 0 || photo.height <= 0) return 'wide'
  const aspect = photo.width / photo.height
  if (aspect < 0.92) return 'portrait'
  if (aspect >= 1.48) return 'wide'
  return 'squareish'
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  const out = items.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/**
 * Groups screensaver photos into an adaptive hybrid deck:
 * - Wide landscapes (>= 1.48) -> full-bleed `full`
 * - Solo/odd portraits & square/4:3 -> `ambientBlur` (Option A)
 * - Paired portraits -> `galleryDiptych` (Option C)
 * - Only when `photos.length >= threshold` (default 50) -> cycles 3-photo `mosaic` layouts (Option D)
 * Every input photo appears in the returned deck exactly once.
 */
export function buildScreensaverDeck(
  photos: ScreensaverPhotoMeta[],
  opts?: { seed?: number; mosaicThreshold?: number }
): ScreensaverSlide[] {
  if (photos.length === 0) return []

  const rand = opts?.seed !== undefined ? mulberry32(opts.seed) : Math.random
  const threshold = opts?.mosaicThreshold ?? MOSAIC_MIN_PHOTOS
  const shuffled = shuffle(photos, rand)

  const portraits: ScreensaverPhotoMeta[] = []
  const wides: ScreensaverPhotoMeta[] = []
  const squareish: ScreensaverPhotoMeta[] = []

  for (const p of shuffled) {
    const kind = classifyPhotoOrientation(p)
    if (kind === 'portrait') portraits.push(p)
    else if (kind === 'wide') wides.push(p)
    else squareish.push(p)
  }

  const slides: ScreensaverSlide[] = []

  // Option D: 3-photo geometric mosaics, gated behind threshold so smaller collections last longer
  if (photos.length >= threshold) {
    const maxMosaics = Math.max(1, Math.floor(photos.length / 9))
    let variantCursor = 0

    for (let m = 0; m < maxMosaics; m++) {
      let picked: MosaicVariant | null = null
      for (let offset = 0; offset < MOSAIC_VARIANTS.length; offset++) {
        const candidate = MOSAIC_VARIANTS[(variantCursor + offset) % MOSAIC_VARIANTS.length]!
        if (candidate === 'portrait-triptych') {
          if (portraits.length >= 3) {
            picked = candidate
            variantCursor = (variantCursor + offset + 1) % MOSAIC_VARIANTS.length
            break
          }
        } else if (portraits.length >= 1 && wides.length >= 2) {
          picked = candidate
          variantCursor = (variantCursor + offset + 1) % MOSAIC_VARIANTS.length
          break
        }
      }
      if (!picked) break

      if (picked === 'portrait-triptych') {
        const p1 = portraits.pop()!
        const p2 = portraits.pop()!
        const p3 = portraits.pop()!
        slides.push({
          kind: 'mosaic',
          variant: picked,
          key: `mosaic:${picked}:${p1.url}|${p2.url}|${p3.url}`,
          photos: [p1, p2, p3]
        })
      } else {
        const p = portraits.pop()!
        const w1 = wides.pop()!
        const w2 = wides.pop()!
        slides.push({
          kind: 'mosaic',
          variant: picked,
          key: `mosaic:${picked}:${p.url}|${w1.url}|${w2.url}`,
          photos: [p, w1, w2]
        })
      }
    }
  }

  // Option C: pair remaining portraits into gallery diptychs; Option A fallback for odd portrait
  while (portraits.length >= 2) {
    const p1 = portraits.pop()!
    const p2 = portraits.pop()!
    slides.push({
      kind: 'galleryDiptych',
      key: `diptych:${p1.url}|${p2.url}`,
      photos: [p1, p2]
    })
  }
  if (portraits.length === 1) {
    const p = portraits.pop()!
    slides.push({
      kind: 'ambientBlur',
      key: `blur:${p.url}`,
      photos: [p]
    })
  }

  // Option A: square/4:3 photos avoid hard cropping or black bars via ambient blur
  for (const s of squareish) {
    slides.push({
      kind: 'ambientBlur',
      key: `blur:${s.url}`,
      photos: [s]
    })
  }

  // Wide landscapes fill the screen cleanly edge-to-edge
  for (const w of wides) {
    slides.push({
      kind: 'full',
      key: `full:${w.url}`,
      photos: [w]
    })
  }

  const deck = shuffle(slides, rand)

  // Light single-pass de-clustering so identical mosaic variants don't sit back-to-back when avoidable
  for (let i = 1; i < deck.length; i++) {
    const prev = deck[i - 1]!
    const curr = deck[i]!
    if (prev.kind === 'mosaic' && curr.kind === 'mosaic' && prev.variant === curr.variant) {
      const swapIdx = deck.findIndex(
        (candidate, j) =>
          j > i && (candidate.kind !== 'mosaic' || candidate.variant !== prev.variant)
      )
      if (swapIdx !== -1) {
        ;[deck[i], deck[swapIdx]] = [deck[swapIdx]!, deck[i]!]
      }
    }
  }

  return deck
}
