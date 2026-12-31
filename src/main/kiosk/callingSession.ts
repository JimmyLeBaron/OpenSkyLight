import { app, session, type BrowserWindow } from 'electron'

export const CALLING_PARTITION = 'persist:video-calling'

const ALLOWED_CALLING_HOSTS = new Set([
  'meet.google.com',
  'accounts.google.com',
  'accounts.youtube.com',
  'messenger.com',
  'facebook.com'
])

const ALLOWED_CALLING_PERMISSIONS = new Set([
  'media',
  'notifications',
  'fullscreen',
  'mediaKeySystem',
  'speaker-selection',
  'clipboard-sanitized-write',
  'clipboard-read'
])

let webContentsHookInstalled = false

/**
 * Strips Electron/OpenSkyLight tokens from a Chromium User-Agent string so
 * Google Sign-In and Facebook Messenger treat the embedded webview as standard Chrome.
 */
export function sanitizeChromeUserAgent(ua: string): string {
  return ua
    .replace(/\s*Electron\/\S+/gi, '')
    .replace(/\s*openskylight\/\S+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/**
 * Returns true only for trusted HTTPS calling/auth origins allowed inside the
 * embedded `persist:video-calling` webview session.
 */
export function isAllowedCallingOrigin(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    if (ALLOWED_CALLING_HOSTS.has(host)) return true
    if (host.endsWith('.messenger.com') || host.endsWith('.facebook.com')) return true
    return false
  } catch {
    return false
  }
}

export function isAllowedCallingPermission(permission: string, requestingOrigin: string): boolean {
  if (!ALLOWED_CALLING_PERMISSIONS.has(permission)) return false
  return isAllowedCallingOrigin(requestingOrigin)
}

/**
 * Hardens and configures the persistent `persist:video-calling` webview session:
 * - Standard Chrome User-Agent (for Google Meet & Messenger sign-in compatibility)
 * - Scoped media/notifications/fullscreen permissions only for calling origins
 * - Keeps sandboxed webPreferences on attached webviews
 * - Intercepts popups (`window.open`) inside the same webview instead of escaping
 */
export function configureCallingWebviewSession(win: BrowserWindow): void {
  const ses = session.fromPartition(CALLING_PARTITION)
  const cleanUa = sanitizeChromeUserAgent(ses.getUserAgent())
  ses.setUserAgent(cleanUa)

  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    return isAllowedCallingPermission(permission, requestingOrigin)
  })
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const reqUrl = details?.requestingUrl || wc?.getURL() || ''
    callback(isAllowedCallingPermission(permission, reqUrl))
  })

  win.webContents.on('will-attach-webview', (_event, webPreferences, params) => {
    if (params?.partition === CALLING_PARTITION) {
      webPreferences.nodeIntegration = false
      webPreferences.contextIsolation = true
      webPreferences.sandbox = true
    }
  })

  if (!webContentsHookInstalled) {
    webContentsHookInstalled = true
    app.on('web-contents-created', (_event, contents) => {
      if (contents.getType() !== 'webview' || contents.session !== ses) return
      contents.setUserAgent(cleanUa)
      contents.setWindowOpenHandler(({ url }) => {
        if (isAllowedCallingOrigin(url)) {
          void contents.loadURL(url)
        }
        return { action: 'deny' }
      })
    })
  }
}
