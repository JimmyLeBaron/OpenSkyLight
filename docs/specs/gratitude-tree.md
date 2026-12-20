# Feature Spec: Family Gratitude Tree

## 1. Overview & Context

This feature is part of the uniform **OpenSkyLight** family calendar kiosk suite (extended-family kiosk units, the local Phone Companion mobile web app, and a unified Family Hub backend).

Each household gets a **Gratitude Tree** where members record things they're grateful for as **typed text messages**, **kid-friendly touchscreen drawings** (with optional typed caption), or **voice recordings** (capped at 30 seconds, with optional typed caption).

---

## 2. Architecture, Sync & Extended-Family Visibility

- **OpenSkyLight-only UI:** Built directly into the OpenSkyLight Electron kiosk app and its existing local Phone Companion mobile web app.
- **Unified Family Hub Backend:** Reuses the same Dockerized backend service, **Group Invite Code**, household display name, and encrypted per-household token (`safeStorage`) established in [family-goals.md](./family-goals.md) and [bargain-finds.md](./bargain-finds.md).
- **Own Tree + Read-Only Extended-Family Browsing:**
  - Each household owns and writes only to its own Gratitude Tree.
  - Households in the same Family Hub group can switch tabs/dropdown to **browse, view, and listen to siblings' families' trees (read-only)**.
  - **Per-household privacy toggle:** Any household can switch its tree to private (local-only / hidden from extended family) in Settings.
- **Sync & Media Storage:**
  - Plugs into OpenSkyLight's existing 60-second sync loop (`scheduler.ts`) and broadcasts updates via `push:dataChanged`.
  - Compressed drawings (PNG/WebP) and voice clips (Opus/WebM or AAC/MP4) are uploaded to the Family Hub backend when sharing is enabled and cached locally in SQLite + a local media directory for instant offline viewing/playback.
- **Phone Companion Microphone Caveat (Engineering Note):**
  - On the Linux Electron kiosk, local microphone recording works directly via PipeWire.
  - On the Phone Companion over plain HTTP LAN (`<kiosk-host>:8420`), mobile browsers (especially iOS Safari) restrict `navigator.mediaDevices.getUserMedia` to secure contexts (HTTPS). The Phone Companion should gracefully support **Text + Drawing** everywhere and enable **Voice** recording whenever served over HTTPS / a secure context.

---

## 3. Tree Cadence & Visual Experience

- **Yearly Keepsake Trees:**
  - Each calendar year starts a fresh tree (e.g., `2026 Tree`).
  - A **year switcher** lets families revisit past years' trees, drawings, and voice recordings as keepsakes.
- **Illustrated Tree View + List/Grid View Toggle:**
  - **Tree View (default):** Illustrated tree canopy where each entry appears as a **leaf colored with the authoring family member's OpenSkyLight color** and displaying a subtle media icon (text / brush / mic). Tapping a leaf opens a detail modal showing the full message, drawing + caption, or audio player + caption, plus author and date. When a tree gets very full over the year, the canopy smoothly scales/paginates older leaves while keeping every leaf accessible.
  - **List / Grid View toggle:** Switchable chronological/filterable card view with filters by family member and media type.
- **Extended-Family Tree Switcher:** Clean household switcher/tabs at the top of the Gratitude Tree page to visit other opted-in households' trees (read-only).
- **Home Screen Tile (`Gratitude Tree`):**
  - Optional tile registered in `tileRegistry` / `AddTileSheet`.
  - Shows a **recent leaves feed** (the 2–3 most recent leaves added by your household) plus a quick **`+ Add Leaf`** button.
  - Tapping the tile opens the full Gratitude Tree page.

---

## 4. Entry Composer (Text, Drawing & Voice)

- **Author Selection:** Touch-friendly pills/avatars populated from OpenSkyLight's `family_members`, plus an optional **`Guest`** author with a custom name (e.g., visiting grandparents).
- **Three Media Formats:**
  1. **Text:** Simple typed gratitude message.
  2. **Drawing:** Kid-friendly touchscreen canvas with a bright color palette (~8–10 colors), 3 brush sizes, eraser, undo, and clear, plus an **optional typed caption**.
  3. **Voice Recording:** Tap-to-record with a live level meter/waveform and a **30-second hard cap** countdown, instant playback preview + re-record before saving, plus an **optional typed caption**.

---

## 5. Kid-Safety, Parent PIN & Remote Companion Unlock

- **Deleting leaves:** Parent-PIN gated (when Parent PIN is enabled) so young children cannot accidentally erase keepsakes.
- **Optional Parent-PIN gating for adding leaves:** Configurable toggle in Settings to require Parent PIN before opening the `+ Add Leaf` composer.
- **Remote PIN unlock via Phone Companion:** When a PIN gate triggers on the kiosk (for adding or deleting leaves), parents can enter/approve the PIN remotely from the **Phone Companion** so children standing at the wall calendar cannot watch the PIN being entered.
  - *Reusable platform capability:* This remote Companion unlock flow can be shared with other Parent-PIN gates across OpenSkyLight.

---

## 6. High-Level Data Model Sketch

*(Non-binding starting point for implementation planning.)*

### Central Family Hub API
- Extend `households` from [family-goals.md](./family-goals.md) / [bargain-finds.md](./bargain-finds.md) with:
  - `gratitude_tree_public` *(boolean, default `true`)*
- `gratitude_leaves`:
  - `id`
  - `group_id`
  - `household_id`
  - `year` *(integer, e.g., `2026`)*
  - `author_member_id` *(nullable for `Guest`)*
  - `author_name` *(text snapshot so names persist cleanly if members change and for extended-family viewing)*
  - `author_color` *(hex color snapshot for leaf rendering)*
  - `kind` (`'text'` | `'drawing'` | `'voice'`)
  - `text_body` *(nullable; used for `'text'`)*
  - `caption` *(nullable; optional caption for `'drawing'` and `'voice'`)*
  - `media_path` *(nullable; compressed image or audio file)*
  - `duration_ms` *(nullable; for `'voice'`, capped at `30000`)*
  - `created_at`
  - `deleted_at` *(nullable tombstone for sync)*

### Local OpenSkyLight SQLite
- Mirrors the household's own `gratitude_leaves` (always persisted locally, even if sharing is off or the Family Hub server is unreachable), caches browsed extended-family trees, and tracks pending uploads/deletes for reliable syncing.
