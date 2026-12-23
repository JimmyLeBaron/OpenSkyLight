import { describe, expect, it } from 'vitest'
import { readImageDimensionsFromBuffer } from '../../src/main/kiosk/photoDimensions'

function makePng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0)
  buf.writeUInt32BE(13, 8)
  buf.write('IHDR', 12, 'ascii')
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  return buf
}

function makeGif(width: number, height: number): Buffer {
  const buf = Buffer.alloc(10)
  buf.write('GIF89a', 0, 'ascii')
  buf.writeUInt16LE(width, 6)
  buf.writeUInt16LE(height, 8)
  return buf
}

function makeBmp(width: number, height: number): Buffer {
  const buf = Buffer.alloc(26)
  buf.write('BM', 0, 'ascii')
  buf.writeInt32LE(width, 18)
  buf.writeInt32LE(height, 22)
  return buf
}

function makeJpeg(width: number, height: number, exifOrientation?: number): Buffer {
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])]

  if (exifOrientation !== undefined) {
    // Little-endian TIFF header + IFD0 with 1 entry (Orientation tag 0x0112)
    const exifPayload = Buffer.alloc(6 + 8 + 2 + 12 + 4)
    exifPayload.write('Exif\0\0', 0, 'ascii')
    const t = 6
    exifPayload.write('II', t, 'ascii')
    exifPayload.writeUInt16LE(0x002a, t + 2)
    exifPayload.writeUInt32LE(8, t + 4) // IFD0 offset
    const ifd = t + 8
    exifPayload.writeUInt16LE(1, ifd) // 1 entry
    exifPayload.writeUInt16LE(0x0112, ifd + 2) // tag Orientation
    exifPayload.writeUInt16LE(3, ifd + 4) // type SHORT
    exifPayload.writeUInt32LE(1, ifd + 6) // count 1
    exifPayload.writeUInt16LE(exifOrientation, ifd + 10) // value
    exifPayload.writeUInt32LE(0, ifd + 14) // next IFD

    const segLen = 2 + exifPayload.length
    const app1 = Buffer.alloc(4)
    app1[0] = 0xff
    app1[1] = 0xe1
    app1.writeUInt16BE(segLen, 2)
    parts.push(app1, exifPayload)
  }

  // SOF0 marker segment
  const sof = Buffer.alloc(11)
  sof[0] = 0xff
  sof[1] = 0xc0
  sof.writeUInt16BE(9, 2) // segment length
  sof[4] = 8 // precision
  sof.writeUInt16BE(height, 5)
  sof.writeUInt16BE(width, 7)
  sof[9] = 3
  parts.push(sof, Buffer.from([0xff, 0xd9]))

  return Buffer.concat(parts)
}

describe('readImageDimensionsFromBuffer', () => {
  it('reads PNG dimensions', () => {
    expect(readImageDimensionsFromBuffer(makePng(1200, 1600))).toEqual({ width: 1200, height: 1600 })
  })

  it('reads GIF dimensions', () => {
    expect(readImageDimensionsFromBuffer(makeGif(800, 600))).toEqual({ width: 800, height: 600 })
  })

  it('reads BMP dimensions including negative top-down height', () => {
    expect(readImageDimensionsFromBuffer(makeBmp(1920, -1080))).toEqual({ width: 1920, height: 1080 })
  })

  it('reads standard JPEG dimensions without EXIF rotation', () => {
    expect(readImageDimensionsFromBuffer(makeJpeg(1600, 1200))).toEqual({ width: 1600, height: 1200 })
    expect(readImageDimensionsFromBuffer(makeJpeg(1600, 1200, 1))).toEqual({ width: 1600, height: 1200 })
  })

  it('swaps JPEG width and height for EXIF Orientation 6 (90° CW)', () => {
    expect(readImageDimensionsFromBuffer(makeJpeg(1920, 1080, 6))).toEqual({ width: 1080, height: 1920 })
  })

  it('returns null for invalid or truncated data', () => {
    expect(readImageDimensionsFromBuffer(Buffer.from('not an image'))).toBeNull()
    expect(readImageDimensionsFromBuffer(Buffer.alloc(4))).toBeNull()
  })
})
