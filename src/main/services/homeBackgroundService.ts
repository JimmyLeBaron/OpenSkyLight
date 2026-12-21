import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { BrowserWindow, dialog } from 'electron'
import type { HomeBackgroundPhotoDto } from '@shared/types'
import { AppError } from './errors'
import type { SettingsService } from './settingsService'

const MAX_PHOTO_BYTES = 12 * 1024 * 1024

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
}

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
}

export function createHomeBackgroundService(deps: {
  dir: string
  settings: SettingsService
  onChanged?: () => void
}) {
  const { dir, settings, onChanged } = deps

  function ensureDir(): void {
    mkdirSync(dir, { recursive: true })
  }

  function findStoredFile(): { path: string; mimeType: string } | null {
    if (!existsSync(dir)) return null
    for (const name of readdirSync(dir)) {
      if (!name.startsWith('wallpaper.')) continue
      const mimeType = EXT_TO_MIME[extname(name).toLowerCase()]
      if (mimeType) return { path: join(dir, name), mimeType }
    }
    return null
  }

  function clearFiles(): void {
    if (!existsSync(dir)) return
    for (const name of readdirSync(dir)) {
      if (name.startsWith('wallpaper.')) {
        try {
          unlinkSync(join(dir, name))
        } catch {
          // ignore
        }
      }
    }
  }

  function saveBytes(buf: Buffer, mimeType: string): HomeBackgroundPhotoDto {
    const ext = MIME_TO_EXT[mimeType.toLowerCase()]
    if (!ext) {
      throw new AppError('INVALID_INPUT', 'Unsupported image format (use JPG, PNG, or WebP)')
    }
    if (buf.length === 0 || buf.length > MAX_PHOTO_BYTES) {
      throw new AppError('INVALID_INPUT', 'Background image must be under 12 MB')
    }
    ensureDir()
    clearFiles()
    const target = join(dir, `wallpaper.${ext}`)
    writeFileSync(target, buf)
    settings.set({ homeBackground: { kind: 'photo' } })
    onChanged?.()
    return {
      mimeType,
      dataUrl: `data:${mimeType};base64,${buf.toString('base64')}`
    }
  }

  function get(): HomeBackgroundPhotoDto | null {
    const found = findStoredFile()
    if (!found) return null
    try {
      const buf = readFileSync(found.path)
      return {
        mimeType: found.mimeType,
        dataUrl: `data:${found.mimeType};base64,${buf.toString('base64')}`
      }
    } catch {
      return null
    }
  }

  function upload(dataUrl: string): HomeBackgroundPhotoDto {
    const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim())
    if (!match) {
      throw new AppError('INVALID_INPUT', 'Invalid image data URL')
    }
    const mimeType = match[1]!.toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1]!.toLowerCase()
    const buf = Buffer.from(match[2]!, 'base64')
    return saveBytes(buf, mimeType)
  }

  async function pickFile(): Promise<HomeBackgroundPhotoDto | null> {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const result = win
      ? await dialog.showOpenDialog(win, {
          title: 'Choose Home Screen Background',
          properties: ['openFile'],
          filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
        })
      : await dialog.showOpenDialog({
          title: 'Choose Home Screen Background',
          properties: ['openFile'],
          filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
        })
    if (result.canceled || result.filePaths.length === 0) return null
    const filePath = result.filePaths[0]!
    const mimeType = EXT_TO_MIME[extname(filePath).toLowerCase()]
    if (!mimeType) {
      throw new AppError('INVALID_INPUT', 'Unsupported image file type')
    }
    const buf = readFileSync(filePath)
    return saveBytes(buf, mimeType)
  }

  function clear(): void {
    clearFiles()
    if (settings.getAll().homeBackground?.kind === 'photo') {
      settings.set({ homeBackground: { kind: 'default' } })
    }
    onChanged?.()
  }

  return { get, upload, pickFile, clear }
}

export type HomeBackgroundService = ReturnType<typeof createHomeBackgroundService>
