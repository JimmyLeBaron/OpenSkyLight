import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openDatabase } from '../../src/main/db/client'
import { createSettingsService } from '../../src/main/services/settingsService'
import { createKiosk } from '../../src/main/kiosk/kiosk'

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII='

describe('screensaver photo upload & management', () => {
  let dir = ''

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = ''
  })

  it('auto-initializes managed folder on first upload, lists entries/thumbs, and deletes safely', () => {
    dir = mkdtempSync(join(tmpdir(), 'osl-ss-photos-'))
    const { db, sqlite } = openDatabase(join(dir, 'test.db'))
    const settings = createSettingsService(db)
    const photosDir = join(dir, 'screensaver-photos')
    const broadcast = vi.fn()
    const kiosk = createKiosk({ settings, broadcast, photosDir })

    // Initially empty and no folder configured
    expect(settings.getAll().screensaver.folder).toBeNull()
    expect(kiosk.listPhotoEntries()).toEqual([])
    expect(kiosk.listPhotos()).toEqual([])

    // First upload creates managed folder & persists it in settings
    const uploaded = kiosk.uploadPhoto({ dataUrl: TINY_PNG, filename: 'family picnic.png' })
    expect(uploaded.name).toMatch(/^family-picnic-\d+-[0-9a-f]{6}\.png$/)
    expect(uploaded.sizeBytes).toBeGreaterThan(20)
    expect(settings.getAll().screensaver.folder).toBe(photosDir)
    expect(broadcast).toHaveBeenCalledWith('push:dataChanged', { domain: 'screensaver' })

    // Appears in both listPhotoEntries and listPhotos (osl-photo://)
    const entries = kiosk.listPhotoEntries()
    expect(entries).toHaveLength(1)
    expect(entries[0]!.name).toBe(uploaded.name)
    expect(kiosk.listPhotos()).toEqual([`osl-photo://photos/${encodeURIComponent(uploaded.name)}`])

    // Thumbnail returns a valid image data URL
    const thumb = kiosk.getPhotoThumb(uploaded.name)
    expect(thumb.name).toBe(uploaded.name)
    expect(thumb.dataUrl).toMatch(/^data:image\/(jpeg|png);base64,/)

    // Path traversal & unsupported MIME are rejected
    expect(() => kiosk.deletePhoto('../test.db')).toThrow(/Invalid photo filename/i)
    expect(() => kiosk.getPhotoThumb('../test.db')).toThrow(/Invalid photo filename/i)
    expect(() => kiosk.uploadPhoto({ dataUrl: 'data:text/plain;base64,aGVsbG8=' })).toThrow(/Unsupported image format/i)

    // Deleting removes the photo and broadcasts refresh
    kiosk.deletePhoto(uploaded.name)
    expect(kiosk.listPhotoEntries()).toEqual([])
    expect(kiosk.listPhotos()).toEqual([])
    expect(broadcast).toHaveBeenCalledTimes(2)

    sqlite.close()
  })
})
