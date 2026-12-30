# Feature Spec: Video Calling (FaceTime, Google Meet & Facebook Messenger)

## 1. Overview & Context

This feature adds family video and voice calling to the uniform **OpenSkyLight** kiosk suite as a **separate installable extension** (`video-calling`), keeping core OpenSkyLight minimal while supporting extended-family deployments (multiple standalone household kiosks).

It unifies three calling services behind one touch-friendly interface:
1. **FaceTime** via native Linux **OpenBubbles** (Flatpak `app.openbubbles.OpenBubbles`)
2. **Google Meet** via native Linux **Chromium** (`meet.google.com`)
3. **Facebook Messenger** via native Linux **Chromium** (`messenger.com`)

---

## 2. Architecture & Extension Surfaces

- **Standalone OpenSkyLight Extension (`video-calling`):**
  - Installed, enabled, and auto-updated through **Settings → Extensions** (matching the host extension framework in `src/shared/extensions.ts`).
  - Declares `hasSettings: true` and contributes:
    1. **Kiosk `Calls` page** (`showInNav: true`, toggleable under Navigation Tabs settings).
    2. **Home `Speed Dial` tile** (`interactive: true`, resizable on the 12×6 Home grid).
    3. **Phone Companion `Calls` page** (`showInNav: true`, full contact and photo management).
- **Local-per-Kiosk Storage:**
  - All contacts, service handles, preferences, and resized contact avatar images live locally inside the extension's `dataDir` (zero external backend dependency across multiple family units).
- **Minimal Host-Side Extension Hooks Required in Core OpenSkyLight:**
  - **Global `overlays` mount slot** in the renderer so an extension can display an incoming-call modal above *any* screen, including the photo screensaver.
  - **Kiosk power/idle helpers** on `ExtensionMainContext`:
    - `host.kiosk.isSleeping()` — lets the extension suppress incoming-call UI overnight.
    - `host.kiosk.wakeScreensaver()` — wakes the display from the photo screensaver when a call arrives.
  - **Parent PIN check helper** on `ExtensionMainContext`:
    - `host.auth.assertUnlocked()` — enforces parental lock on kiosk contact edits while keeping Phone Companion editing frictionless.

---

## 3. Contacts & Multi-Service Model

Each household manages its own local directory of approved family/friend contacts.

- **Contact fields:**
  - `id` (string)
  - `name` (display name)
  - `color` (fallback avatar color from the palette)
  - `photoPath` (optional resized avatar image stored in `dataDir`; falls back to initials + `color`)
  - `favorite` (boolean — pins the contact to the Home **Speed Dial** tile)
  - `sortOrder` (integer)
  - `services[]` — **one or more** service endpoints per contact, with **one marked `isDefault: true`**:
    - `provider`: `'facetime' | 'meet' | 'messenger'`
    - `handle`: FaceTime email/phone handle, Google Meet email/link, or Messenger thread/user ID
    - `label`: optional short note (e.g., `"Home"`, `"Mobile"`)
    - `isDefault`: boolean
- **Edit Permissions:**
  - **Phone Companion:** Add, edit, reorder, favorite, delete contacts, and upload contact photos anytime (already authenticated via companion pairing token).
  - **Kiosk:** Add/edit/delete contacts is gated behind the existing **Parent PIN** (`host.auth.assertUnlocked()`), keeping wall-mounted usage kid-safe.

---

## 4. Kiosk & Phone Companion UI Flows

### Home Screen Speed Dial Tile
- Displays pinned **Favorite** contacts in an auto-fitting grid of large, touch-friendly circular avatars (custom photo or colored initials).
- Each avatar displays a small **default-service icon badge** in the corner (FaceTime / Meet / Messenger).
- Header includes an **`All →`** shortcut that navigates to the full `Calls` tab.
- If no favorites exist yet, renders a calm empty state prompting setup from the Calls tab or Phone Companion.

### Kiosk `Calls` Tab
- **Clean contacts directory** ordered with Favorites first, then remaining contacts — **no call history log and no missed-call badges** (avoids false alarms when calls are answered on another device like a phone).
- **Compact quick-launcher bar** showing direct launch buttons only for **enabled** services (`FaceTime`, `Google Meet`, `Messenger`). No ad-hoc Meet code input field.
- **Parent-PIN-gated `Edit` / `Add Contact` control** in the header.

### Call Confirmation Card
- Tapping any contact on either the **Speed Dial** tile or the **`Calls`** tab opens a centered confirmation modal (prevents accidental kid taps):
  - Large contact avatar and name.
  - Primary large **`Video Call`** button for the currently selected service (pre-selected to the contact's default service).
  - Smaller secondary **`Audio`** button when the selected service supports voice-only calls (**FaceTime** and **Messenger**).
  - **Service-switcher pills** when the contact has multiple services configured (e.g., FaceTime / Messenger).
  - **`Cancel`** button.
- Confirming a call launches or raises the target calling window fullscreen (OpenBubbles or the pinned Chromium tab), keeping the compositor's draggable **`← Back`** and **`⌨ Keyboard`** pills accessible to return to OpenSkyLight.

### Phone Companion `Calls` Page
- Full CRUD for contacts (name, Favorite toggle, sort order, multiple service endpoints + default picker).
- Upload, replace, or remove contact avatar photos directly from the phone's camera roll (resized before storage in `dataDir`).
- Only shows services currently enabled in Extension Settings.

---

## 5. Incoming Calls

- **Visual Overlay:**
  - Large centered incoming-call card over the darkened `--color-scrim` backdrop — easy to see and tap from across a kitchen.
  - Shows a pulsing avatar (matched contact photo/initials, or raw caller label if unknown), service badge, caller name, and oversized **`Answer`** (raises the calling app window fullscreen) and **`Dismiss`** buttons.
  - Visual-only popup: relies on the calling app's own ringtone (GNOME notification banners can be hidden via `org.gnome.desktop.notifications show-banners false`).
- **Screensaver & Sleep Schedule Behavior:**
  - **Photo screensaver active:** Automatically wakes the screensaver and displays the incoming-call card.
  - **Sleep schedule active:** Completely suppressed — no popup and no screen wake overnight.
- **Detection Path (Linux):**
  - A D-Bus `org.freedesktop.Notifications` listener in the extension's main process monitors incoming call notifications from OpenBubbles and Chromium (`meet.google.com` / `messenger.com`), matches sender text against saved contacts, and broadcasts an event to the renderer `overlays` slot.

---

## 6. Extension Settings (Multi-Unit Setup)

Designed so onboarding each kiosk unit in a multi-household deployment takes only a couple of minutes:

- **Per-service enable toggles:** `FaceTime (OpenBubbles)`, `Google Meet`, and `Facebook Messenger`. Disabled services are hidden from the `Calls` quick-launcher bar and contact editors.
- **Live readiness status badges:** Per-service health indicator (e.g., OpenBubbles running/configured, background Chromium running, D-Bus notification listener active).
- **`Sign in / Open setup` buttons:** Launches each service fullscreen so the installer/parent can sign in and grant camera/mic permissions once.
- **Master `Incoming calls` toggle:** Enables or disables the incoming-call overlay and notification listener globally.

---

## 7. Linux Runtime & Hardware Integration Notes

- **Native Linux runtimes (no Waydroid):** All three services run natively on Linux to use `/dev/video0` and PipeWire directly (avoiding Android container camera HAL crashes):
  - **OpenBubbles** Flatpak (`app.openbubbles.OpenBubbles`) with GStreamer hardware video and PipeWire echo cancellation. Each household unit requires its own dedicated kiosk Apple Account registration.
  - **Chromium** running a persistent background profile with pinned `meet.google.com` and `messenger.com` tabs so incoming web calls can ring.
- **Window switching & exit pills:** The kiosk GNOME Shell extension raises the requested external app fullscreen and keeps draggable **`← Back`** and **`⌨ Keyboard`** pills visible above it.
- **Webcam contention:** OpenSkyLight's webcam auto-brightness service detects `EBUSY` (`camera_busy`) and automatically pauses polling while a video call holds `/dev/video0`.

---

## 8. High-Level Data Model & IPC Sketch

*(Non-binding starting point for implementation planning.)*

### Extension Data (`<dataDir>/contacts.json` + `<dataDir>/avatars/<id>.jpg`)
```ts
type CallProvider = 'facetime' | 'meet' | 'messenger'

interface ContactService {
  provider: CallProvider
  handle: string
  label?: string
  isDefault: boolean
}

interface CallContact {
  id: string
  name: string
  color: string
  photoFile: string | null
  favorite: boolean
  sortOrder: number
  services: ContactService[]
}

interface VideoCallingSettings {
  incomingCallsEnabled: boolean
  enabledServices: Record<CallProvider, boolean>
}
```

### Extension IPC Methods (`extensions:invoke` on `video-calling`)
- `contacts:list` (companion + kiosk)
- `contacts:save` (companion + PIN-gated kiosk)
- `contacts:delete` (companion + PIN-gated kiosk)
- `contacts:uploadPhoto` / `contacts:getPhoto` / `contacts:deletePhoto` (companion + PIN-gated kiosk)
- `call:start` `{ contactId, provider, mode: 'video' | 'audio' }`
- `call:openApp` `{ provider }`
- `incoming:getActive` / `incoming:answer` / `incoming:dismiss`
- `services:getStatus` / `services:openSetup` `{ provider }`
