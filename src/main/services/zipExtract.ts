import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, posix, resolve, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'

const EOCD_SIG = 0x06054b50
const CD_SIG = 0x02014b50
const LFH_SIG = 0x04034b50

const MAX_FILES = 500
const MAX_TOTAL_BYTES = 25 * 1024 * 1024

interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
}

function findEocd(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65557)
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i
  }
  throw new Error('Invalid ZIP archive: end-of-central-directory record not found')
}

function parseEntries(buf: Buffer): ZipEntry[] {
  const eocdOff = findEocd(buf)
  const totalEntries = buf.readUInt16LE(eocdOff + 10)
  const cdOffset = buf.readUInt32LE(eocdOff + 16)
  if (totalEntries > MAX_FILES) {
    throw new Error(`ZIP archive contains too many files (${totalEntries} > ${MAX_FILES})`)
  }

  const entries: ZipEntry[] = []
  let pos = cdOffset
  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== CD_SIG) {
      throw new Error('Corrupt ZIP central directory')
    }
    const method = buf.readUInt16LE(pos + 10)
    const compressedSize = buf.readUInt32LE(pos + 20)
    const uncompressedSize = buf.readUInt32LE(pos + 24)
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localHeaderOffset = buf.readUInt32LE(pos + 42)
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')
    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset })
    pos += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

function normalizeZipPath(raw: string): string {
  const unix = raw.replace(/\\/g, '/')
  if (unix.startsWith('/') || /^[a-zA-Z]:/.test(unix)) {
    throw new Error(`Unsafe absolute path in ZIP: ${raw}`)
  }
  const clean = posix.normalize(unix)
  if (clean === '..' || clean.startsWith('../')) {
    throw new Error(`Unsafe path traversal in ZIP: ${raw}`)
  }
  return clean
}

/**
 * Safely extracts a ZIP buffer into `destDir` with Zip-Slip protection.
 * If all files share a single top-level wrapper folder containing `manifest.json`,
 * that wrapper folder is stripped automatically.
 */
export function extractZipSafely(buf: Buffer, destDir: string): void {
  const entries = parseEntries(buf)
  const fileEntries = entries.filter((e) => !e.name.endsWith('/'))

  // Detect single top-level wrapper folder (common in GitHub release zips)
  let stripPrefix = ''
  const normNames = fileEntries.map((e) => normalizeZipPath(e.name))
  const hasRootManifest = normNames.includes('manifest.json')
  if (!hasRootManifest && normNames.length > 0) {
    const firstParts = new Set(normNames.map((n) => n.split('/')[0]))
    if (firstParts.size === 1) {
      const candidate = `${[...firstParts][0]}/`
      if (normNames.includes(`${candidate}manifest.json`)) {
        stripPrefix = candidate
      }
    }
  }

  const rootResolved = resolve(destDir)
  mkdirSync(rootResolved, { recursive: true })

  let totalBytes = 0
  for (const entry of fileEntries) {
    let rel = normalizeZipPath(entry.name)
    if (stripPrefix && rel.startsWith(stripPrefix)) {
      rel = rel.slice(stripPrefix.length)
    }
    if (!rel || rel === '.') continue

    const target = resolve(rootResolved, rel)
    if (target !== rootResolved && !target.startsWith(rootResolved + sep)) {
      throw new Error(`Unsafe ZIP target outside destination: ${entry.name}`)
    }

    const lfhOff = entry.localHeaderOffset
    if (lfhOff + 30 > buf.length || buf.readUInt32LE(lfhOff) !== LFH_SIG) {
      throw new Error(`Corrupt ZIP local file header for ${entry.name}`)
    }
    const lfhNameLen = buf.readUInt16LE(lfhOff + 26)
    const lfhExtraLen = buf.readUInt16LE(lfhOff + 28)
    const dataStart = lfhOff + 30 + lfhNameLen + lfhExtraLen
    const compressed = buf.subarray(dataStart, dataStart + entry.compressedSize)

    let out: Buffer
    if (entry.method === 0) {
      out = compressed
    } else if (entry.method === 8) {
      out = inflateRawSync(compressed)
    } else {
      throw new Error(`Unsupported ZIP compression method ${entry.method} for ${entry.name}`)
    }

    totalBytes += out.length
    if (totalBytes > MAX_TOTAL_BYTES) {
      throw new Error(`ZIP archive exceeds maximum uncompressed size (${MAX_TOTAL_BYTES} bytes)`)
    }

    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, out)
  }
}
