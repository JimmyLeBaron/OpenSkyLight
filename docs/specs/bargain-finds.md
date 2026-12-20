# Feature Spec: Shared Grocery Store Bargain Finds

## 1. Overview & Context

This feature is part of the uniform **OpenSkyLight** family calendar kiosk suite (extended-family kiosk units, the local Phone Companion mobile web app, and a shared Family Hub backend).

It lets extended-family households share good grocery store deals they recently spotted, using either a structured deal form or plain-text entry.

---

## 2. Architecture & Delivery Surfaces

- **OpenSkyLight-only UI:** Built directly into the OpenSkyLight Electron kiosk app and its existing local Phone Companion mobile web app. No separate public or remote web UI; families post from their kiosk or Phone Companion when at home (or over Tailscale).
- **Unified Family Hub Backend:** Reuses the exact same Dockerized backend service (behind Caddy) and the same **Group Invite Code** + encrypted per-household token (`safeStorage`) established in [family-goals.md](./family-goals.md).
- **Household Attribution:**
  - Households configure a **household display name** (e.g., `"Alex's Family"`) when joining the Family Hub group.
  - Bargain posts display the posting household's display name and a relative timestamp (e.g., `2d ago`).
  - *Privacy boundary:* Temple Attendance in the same Family Hub backend remains strictly anonymous and never exposes household display names.
- **Sync Strategy:**
  - Plugs into OpenSkyLight's existing 60-second sync loop (`scheduler.ts`) and broadcasts updates via `push:dataChanged`.
  - Uses optimistic local updates with immediate push to the server on post, edit, delete, or `Deal Ended`.
- **Home Screen & Navigation:**
  - **Optional `Bargain Finds` Home tile** registered in `tileRegistry` / `AddTileSheet`: shows the latest 3–4 active deals (item + store + price, or a short snippet for Quick Notes) with a quick `+` button to post and tap-through to the full page.
  - **Dedicated `Bargains` page:** Added to OpenSkyLight's main navigation.
  - **Phone Companion:** Matching **Bargains** view for browsing, filtering, and posting deals (with easy mobile photo upload).

---

## 3. Deal Entry Composer (Structured vs. Quick Note + Photo)

A **two-tab composer** lets posters pick the format that fits the deal:

### Tab 1: `Structured`
- **Item name** *(required)*
- **Store** *(required)* — free-text input with quick-pick chips from recently used stores in the group
- **Price / Cost** *(required)* — flexible text string (e.g., `$2.99`, `$1.50/lb`, `2 for $5`)
- **Coupon / Promo code** *(optional)*
- **Notes / Details** *(optional)*
- **Expiration** — defaults to **14 days** auto-expire; supports an explicit expiration date or an **`Ongoing / Everyday Deal`** toggle (no expiration)

### Tab 2: `Quick Note` (Plain Text)
- **Free-text body** *(required)*
- **Store tag** *(optional)* — with quick-pick chips from recently used stores
- **Expiration** — same default **14-day** auto-expire, explicit expiration date, or **`Ongoing / Everyday Deal`** toggle

### Optional Photo Attachment (Both Tabs)
- Supports uploading a compressed photo attachment on either tab (especially convenient from the Phone Companion).
- Rendered as a thumbnail on the deal card, with tap-to-open **lightbox** on the full Bargains page.

---

## 4. Deal Lifespan, Expiration & Management

- **Default auto-expiration:** 14 days from creation when no explicit expiration date is set and `Ongoing / Everyday Deal` is off.
- **Explicit expiration date:** Automatically expires after the chosen date.
- **Ongoing / Everyday Deals:** Toggleable indefinite mode for everyday low prices (not temporary sales); never auto-expires and displays a subtle `Everyday` / `Ongoing` badge.
- **Single-post only:** No comment threads and no reactions/likes—keeps the kiosk UI clean and scannable.
- **Permissions & actions:**
  - **Anyone in the family group** can tap **`Deal Ended`** if they notice a deal is no longer available.
  - **Only the posting household** can **Edit** or **Delete** their own post.
- **Archive & pruning:**
  - Expired or manually ended deals leave the active feed and remain viewable under the **`Expired`** filter.
  - Auto-pruned from the server 30 days after expiration/ending.

---

## 5. Filtering, Search & Deferred Integrations

### Bargains Page Controls
- **Filter chips:** `All`, **`Everyday Deals`**, **`Expired`**, plus dynamic **Store** filter chips based on active/recent posts.
- **Search input:** Filters deals by item name, store, notes, coupon code, or Quick Note body.
- **Actions:** `+ Share a Deal` button, photo lightbox viewer, `Deal Ended` (all households), and `Edit` / `Delete` (posting household only).

### Deferred Future Hook (Not in Initial Scope)
- **One-tap "Add to Shopping List"** is intentionally skipped for now. It should be revisited once a unified grocery list architecture across OpenSkyLight Lists, Mealie, and Paprika is planned.

---

## 6. High-Level Data Model Sketch

*(Non-binding starting point for implementation planning.)*

### Central Family Hub API
- Extend `households` from [family-goals.md](./family-goals.md) with:
  - `display_name` *(text, required on join/update; used for Bargain Finds attribution, never returned by Temple Attendance aggregate endpoints)*
- `bargain_posts`:
  - `id`
  - `group_id`
  - `household_id`
  - `mode` (`'structured'` | `'note'`)
  - `item_name` *(nullable for `'note'`)*
  - `store` *(nullable for `'note'`)*
  - `price` *(text, nullable for `'note'`)*
  - `coupon_code` *(nullable)*
  - `notes` *(nullable)*
  - `body_text` *(nullable for `'structured'`)*
  - `photo_path` *(nullable)*
  - `is_ongoing` *(boolean, default `false`)*
  - `expires_at` *(nullable timestamp when `is_ongoing = true`)*
  - `ended_at` *(nullable timestamp)*
  - `ended_by_household_id` *(nullable)*
  - `created_at`
  - `updated_at`

### Local OpenSkyLight SQLite
- Local cache table mirroring active/recently expired `bargain_posts` (plus cached thumbnail paths) so the kiosk UI renders instantaneously and stays resilient when the Family Hub server is temporarily unreachable.
