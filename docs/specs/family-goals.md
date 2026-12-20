# Feature Spec: Family Goals (Temple Attendance & Scripture Study)

## 1. Overview & Context

This feature is part of the uniform **OpenSkyLight** family calendar kiosk suite (extended-family kiosk units, the local Phone Companion mobile web app, and a shared Family Hub backend).

It provides two complementary goal trackers inside OpenSkyLight:
1. **Shared Temple Attendance** — an opt-in, monthly, extended-family pooled goal displayed as an anonymous circle grid.
2. **Local Scripture Study** — a household-local daily tracker with customizable rows (family, per-member, and custom labels).

---

## 2. Architecture & Delivery Surfaces

- **OpenSkyLight-only UI:** Built directly into the OpenSkyLight Electron kiosk app and its existing Phone Companion mobile web app. No separate standalone/public web UI.
- **Central Goals API (Family Hub server):** A lightweight Dockerized service behind Caddy (e.g., `https://hub.example.com`) that persists and aggregates shared Temple Attendance pools across households.
- **Group Pairing & Authentication:**
  - Configured in both Kiosk Settings and Phone Companion Settings using a **Server URL** and a shared **Group Invite Code** (e.g., `FAMILY-2026`).
  - On join, the server issues a private per-household token, stored encrypted via Electron `safeStorage` (never plaintext in settings JSON).
  - No passwords or user accounts are required. The backend supports multiple groups cleanly if ever needed.
- **Sync Strategy:**
  - Plugs into OpenSkyLight's existing 60-second sync loop (`scheduler.ts`) and broadcasts updates via `push:dataChanged`.
  - Uses optimistic local updates with immediate push to the server on user interaction (check-off, undo, opt-in, or goal change).
- **Home Screen & Navigation:**
  - **Two separate optional Home tiles** registered in `tileRegistry` / `AddTileSheet`:
    1. **Temple Goal tile:** Displays the live shared circle grid with a quick `+1` button (or the monthly opt-in prompt if the household has not opted in yet this month).
    2. **Scripture Study tile:** Compact, one-tap check-offs for **today** across active study tracks.
  - **Dedicated `Goals` page:** Added to OpenSkyLight's main navigation (and opened by tapping either Home tile) with full progress details, opt-in/goal editing, month history, and full monthly Scripture Study grids/streaks.
  - **Phone Companion:** Matching **Goals** view (Temple grid, `+1` / Undo, opt-in & goal edit, Scripture Study daily check-offs) plus group connection fields in Companion Settings.

---

## 3. Temple Attendance (Extended Family Shared, Monthly)

### Household Unit & Anonymity
- **One shared monthly goal per household:** Each household sets a single integer target representing total individual attendances for the month (e.g., Mom plans 3 + Dad plans 2 → household goal of `5`).
- **One circle = one attendance:** Each `+1` tap represents a single person attending the temple and fills one circle in both the household's count and the extended family's pooled grid.
- **No attribution or dates in the UI:** Individual names and trip dates are not tracked or displayed—only aggregate completion counts.

### Monthly Fresh Opt-In (Gated View)
- **Active opt-in each month:** Households do not auto-enroll at month rollover. Each new month starts un-opted-in so participation is intentional.
- **Pre-filled confirmation:** The monthly opt-in input is **pre-filled with the household's previous month's goal** (editable), allowing one-tap confirmation.
- **Gated grid visibility:** **The shared circle grid is hidden until the household confirms its goal for the current month.** Once opted in, the household's target joins the pooled total and the shared grid is revealed.
- **Mid-month adjustments:** Opted-in households can adjust their monthly goal at any time during the month, dynamically updating the pooled target.

### Shared Circle Grid & Overflow
- **Pooled target:** Sum of `target_count` across all opted-in households in the group for the current month (e.g., `15`).
- **Anonymous uniform circles:** All filled circles in the shared grid look identical, preserving full anonymity across households (you cannot tell whose circles are filled).
- **Bonus overflow circles:** When the group's total attendances exceed the pooled goal, distinct **bonus/gold overflow circles** are appended beyond the target grid (e.g., `16 / 15`).

### Household Portion, Controls & History
- **Own-portion indicator:** A separate compact badge/progress bar displays only the local household's own progress (e.g., `Your household: 2 / 5`), kept separate from the anonymous shared grid.
- **Controls & gating:**
  - Open one-tap **`+1`** and subtle **`Undo`** (`-1`, clamped at `0` for the local household) with **no Parent PIN friction**.
  - Group connection / invite-code / server settings remain parent-gated in Settings like other integrations.
- **Month history:** Browsable read-only month switcher (`< Month Year >`) on the Goals page to view past months' completed grids and totals.

---

## 4. Scripture Study (Local Household, Daily)

### Storage & Scope
- Stored **locally in OpenSkyLight's SQLite database**.
- **Not pooled** or shared across extended family households.

### Flexible Tracking Rows (Custom Labels)
- Supports three kinds of rows, all driven by a uniform tracking row model with a customizable label:
  1. **Default `Family Study` row.**
  2. **Optional per-member rows:** Toggled on/off from OpenSkyLight's existing `family_members` list.
  3. **Custom-labeled rows:** Users can create, rename, reorder, and archive arbitrary custom rows with any label (e.g., `"Couple's Study"`, `"Come Follow Me"`, `"Book of Mormon"`, or specific study materials/pairings).

### Visuals & Interactions
- **Goals page:**
  - Each active row renders a **monthly circle grid** (1 circle per day of the month; no numeric monthly target required).
  - Tap any day up through **today** in the current month to toggle completion on/off.
  - Displays each row's **current streak** and **days-this-month** count.
  - Includes a month switcher (`< Month Year >`) to browse past months.
- **Home tile:**
  - Compact list showing **today's** one-tap check-offs for each active row.

---

## 5. High-Level Data Model Sketch

*(Non-binding starting point for implementation planning.)*

### Central Family Hub Goals API
- `groups(id, name, invite_code_hash, created_at)`
- `households(id, group_id, token_hash, created_at)`
- `monthly_goals(group_id, household_id, month, target_count, opted_in_at)` — composite key `(group_id, household_id, month)`, where `month` is `YYYY-MM`.
- `monthly_completions(group_id, household_id, month, completed_count)` — composite key `(group_id, household_id, month)`, clamped `>= 0`.
- Aggregate endpoint returns only `{ pooled_target, pooled_completed, my_target, my_completed, opted_in, last_month_target }` for a given `month`—no per-household breakdown is exposed to other households.

### Local OpenSkyLight SQLite
- `scripture_tracks(id, label, member_id nullable, sort_order, active)`
- `scripture_logs(track_id, date_iso)` — composite key `(track_id, date_iso)`, where `date_iso` is `YYYY-MM-DD`.
- Local cache / pending-sync table (or state) for Temple Attendance so the kiosk UI renders instantly and stays resilient if the Family Hub server is temporarily unreachable.
