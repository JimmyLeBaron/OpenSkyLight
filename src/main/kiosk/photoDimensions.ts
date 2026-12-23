import { closeSync, openSync, readSync } from 'node:fs'

export interface ImageDimensions {
  width: number
  height: number
}

const MAX_HEADER_BYTES = 65_536

const SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf
])

function readExifOrientationSwapped(buf: Buffer, tiffStart: number, limit: number): boolean {
  if (tiffStart + 8 > limit) return false
  const endian = buf.toString('ascii', tiffStart, tiffStart + 2)
  const le = endian === 'II'
  if (!le && endian !== 'MM') return false

  const readU16 = (off: number): number => (le ? buf.readUInt16LE(off) : buf.readUInt16BE(off))
  const readU32 = (off: number): number => (le ? buf.readUInt32LE(off) : buf.readUInt32BE(off))

  if (readU16(tiffStart + 2) !== 0x002a) return false
  const ifdOffset = readU32(tiffStart + 4)
  const ifdStart = tiffStart + ifdOffset
  if (ifdStart + 2 > limit) return false

  const entryCount = readU16(ifdStart)
  for (let i = 0; i < entryCount; i++) {
    const entryOff = ifdStart + 2 + i * 12
    if (entryOff + 12 > limit) break
    const tag = readU16(entryOff)
    if (tag !== 0x0112) continue
    const type = readU16(entryOff + 2)
    // Orientation is SHORT (type 3), stored inline at entryOff + 8
    const orientation = type === 3 ? readU16(entryOff + 8) : buf.readUInt8(entryOff + 8)
    return orientation >= 5 && orientation <= 8
  }
  return false
}

function parseJpeg(buf: Buffer): ImageDimensions | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null
  let pos = 2
  let swapped = false

  while (pos + 4 <= buf.length) {
    if (buf[pos] !== 0xff) {
      pos++
      continue
    }
    while (pos < buf.length && buf[pos] === 0xff) pos++
    if (pos >= buf.length) break
    const marker = buf[pos++]

    // Standalone markers without length
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (marker === 0xd8 || marker === 0xd9 || marker === 0xda) break
    if (pos + 2 > buf.length) break

    const segLen = buf.readUInt16BE(pos)
    if (segLen < 2 || pos + segLen > buf.length) break

    if (marker === 0xe1 && segLen >= 10) {
      if (buf.toString('ascii', pos + 2, pos + 8) === 'Exif\0\0') {
        swapped = readExifOrientationSwapped(buf, pos + 8, pos + segLen)
      }
    } else if (SOF_MARKERS.has(marker) && segLen >= 7) {
      const height = buf.readUInt16BE(pos + 3)
      const width = buf.readUInt16BE(pos + 5)
      if (width <= 0 || height <= 0) return null
      return swapped ? { width: height, height: width } : { width, height }
    }

    pos += segLen
  }
  return null
}

function parseWebp(buf: Buffer): ImageDimensions | null {
  if (buf.length < 30) return null
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null
  const chunk = buf.toString('ascii', 12, 16)

  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16))
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16))
    return width > 0 && height > 0 ? { width, height } : null
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff
    const height = buf.readUInt16LE(28) & 0x3fff
    return width > 0 && height > 0 ? { width, height } : null
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    if (buf[20] !== 0x2f) return null
    const bits = buf.readUInt32LE(21)
    const width = (bits & 0x3fff) + 1
    const height = ((bits >> 14) & 0x3fff) + 1
    return width > 0 && height > 0 ? { width, height } : null
  }
  return null
}

/**
 * Fast, dependency-free header reader for PNG, GIF, BMP, WebP, and JPEG (with EXIF
 * Orientation swap support) so we never decode full bitmaps just to check aspect ratio.
 */
export function readImageDimensionsFromBuffer(buf: Buffer): ImageDimensions | null {
  if (buf.length < 10) return null

  // PNG
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    return width > 0 && height > 0 ? { width, height } : null
  }

  // GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    const width = buf.readUInt16LE(6)
    const height = buf.readUInt16LE(8)
    return width > 0 && height > 0 ? { width, height } : null
  }

  // BMP
  if (buf.length >= 26 && buf[0] === 0x42 && buf[1] === 0x4d) {
    const width = buf.readInt32LE(18)
    const height = Math.abs(buf.readInt32LE(22))
    return width > 0 && height > 0 ? { width, height } : null
  }

  // WebP
  const webp = parseWebp(buf)
  if (webp) return webp

  // JPEG (with EXIF orientation)
  return parseJpeg(buf)
}

export function readImageDimensions(filePath: string): ImageDimensions | null {
  let fd: number | null = null
  try {
    fd = openSync(filePath, 'r')
    const buf = Buffer.allocUnsafe(MAX_HEADER_BYTES)
    const bytesRead = readSync(fd, buf, 0, MAX_HEADER_BYTES, 0)
    if (bytesRead <= 0) return null
    return readImageDimensionsFromBuffer(buf.subarray(0, bytesRead))
  } catch {
    return null
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {
        // ignore close error
      }
    }
  }
}
