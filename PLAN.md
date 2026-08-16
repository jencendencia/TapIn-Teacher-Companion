# TapIn Teacher Companion — Plan

A **separate Electron desktop app** for teachers that reads and writes the **same
shared MySQL database** as TapIn School (the gate kiosk). Teachers get their
section's attendance, can excused-day a student (which self-heals badges), do a
manual check-in/out, view reports and exports, and see badges/leaderboards —
without touching the kiosk or the admin dashboard.

> Companion to `TapIn School` (Electron + React + MySQL). Shares the
> `tapin_school` database over the school LAN. No kiosk/QR/SMS code is copied
> over — this app is deliberately lighter.

---

## 1. Decisions (confirmed with the product owner)

| Decision | Choice |
| --- | --- |
| Scope (v1) | Live section attendance · excused-day management · reports & exports · badges & leaderboard · manual check-in/out |
| Identity | Two roles sign in here: **`teacher`** (created in this app) and **`dept_head`** (created by the kiosk admin on the Users & Roles page, sections assigned there). Both live in the shared `users` table. |
| Teacher ↔ section link | New **`teacher_sections` mapping table** (user_id → grade_section + school_year), shared with the kiosk for dept-head section assignment |
| Teacher management | **Department heads only** — they add teachers and assign them to *their own* sections; plain teachers don't see a Teachers tab |
| Stack | Electron + React (Vite) + TypeScript + `mysql2` direct connection — same conventions as TapIn School, lighter surface |

## 2. How it connects

- Reuses TapIn School's **config resolution**: saved connection
  (`userData/db-config.json`) → `.env` / OS env → defaults (`127.0.0.1 / 3306 /
  root / tapin_school`).
- A **Connect-to-database** dialog in the title bar lets teachers point the app
  at the school's MySQL server (same flow as the kiosk app).
- Every machine opens a small pool (`connectionLimit: 3`, overridable via
  `DB_POOL`) so N teacher machines stay well under MySQL's `max_connections`.
- **No schema the kiosk owns is changed destructively.** This app only:
  1. `CREATE TABLE IF NOT EXISTS teacher_sections` (new table — the kiosk never
     touches it).
  2. Extends `users.role` `ENUM('admin','staff')` →
     `ENUM('admin','staff','teacher','dept_head')` (information_schema-guarded
     `ALTER`, wrapped in the shared `tapin:schema` `GET_LOCK` so two machines
     can't race it).
- The kiosk app is **unaffected**: its `login()` still only admits `role='admin'`,
  staff PIN checks only look at `pin_hash`, and its user CRUD only creates
  admin/staff/dept_head. Teacher accounts appear read-only in the kiosk admin's
  Users list (managed from here instead).

## 3. Shared-DB data model (this app's schema bootstrap)

```sql
-- New table, created idempotently:
CREATE TABLE IF NOT EXISTS teacher_sections (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  teacher_id INT UNSIGNED NOT NULL,
  grade_section VARCHAR(40) NOT NULL,
  school_year VARCHAR(32) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_teacher_section (teacher_id, grade_section, school_year),
  CONSTRAINT fk_ts_teacher FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Idempotent migration (guarded by information_schema + GET_LOCK):
-- ALTER TABLE users MODIFY role ENUM('admin','staff','teacher','dept_head') NOT NULL DEFAULT 'admin'
```

Everything else is **read/write on existing tables**:

| Table | Use by this app |
| --- | --- |
| `users` | Teacher accounts (username + pbkdf2 password hash) |
| `students` | Roster (active students, `grade_section` = current-year live section) |
| `attendance_logs` | Today's scans, manual check-in/out (`source='MANUAL'`), flags, reports |
| `sections` | Section registry (adviser name/email) for assignment UI |
| `school_years`, `enrollments` | Current-year resolution + roster grouping |
| `excuses` | Excused days |
| `student_badges` | Badge reads + recompute |
| `settings` | Bell times (for LATE/EARLY flags, shared with the kiosk) |

**Manual check-in deliberately does NOT write `sms_logs`** — teacher-initiated
marks shouldn't double-notify parents, and this app carries no SMS config.

## 4. Badge integrity (important)

The kiosk app recomputes badges from source data (scans + excuses + school days).
If this app only inserted `excuses` rows, stored badges would go stale until the
kiosk's periodic recompute. So this app **ports the same evaluator**
(`recomputeStudent`): after an excuse add/remove it re-derives that student's
badges and diffs the stored rows — identical rules, no drift.

## 5. Screens (renderer)

| Screen | What it does |
| --- | --- |
| **Login** | Username + password against `users` (roles `teacher` / `dept_head`). DB online indicator + Connect-to-database link. First-run "create the first account" setup only when the DB has no teacher/dept-head accounts. |
| **Dashboard** | Section selector (from the teacher's mapping); today's stats: present / absent / late / early, plus the absent list and recent scans. |
| **Roster** | Full section roster with today's IN/OUT per student (first IN / last OUT, flag), per-student day drilldown, and **manual check-in/out** buttons. |
| **Excused days** | Per student: add/remove excused days (SICK / RELIGIOUS / SCHOOL_ACTIVITY / OTHER) with note; self-heals badges on save. |
| **Reports** | Per-student summary, per-section summary, absentee list, tardiness list, and an SF2-style register matrix — date-range filtered, exportable to **Excel (.xlsx)** and **PDF**, plus CSV. |
| **Badges** | Per-student earned badges + current-week progress; section leaderboard (score, attendance/punctuality counts). |
| **Teachers** | **Dept heads only.** Manage teacher accounts (create/edit/delete, reset password) and assign/remove sections — limited to the sections the dept head manages (set by the kiosk admin on Users & Roles). Unassigned teachers are visible to any dept head; edits never touch other departments' mappings. |

## 6. App structure

```
TapIn Teacher Companion app/
  PLAN.md
  package.json  tsconfig.json  tsconfig.electron.json  vite.config.ts  index.html
  .env.example  .gitignore
  shared/
    types.ts            TeacherApi contract + copied constants (BADGE_INFO, excuses, badges…)
    badge-windows.ts    calendar math, copied verbatim from TapIn School (dependency-free)
  electron/
    main.ts             window, env load, DB boot, IPC registration
    preload.ts          contextBridge → window.tapinTeacher
    ipc.ts              all ipcMain handlers (mirror the TeacherApi contract)
    lib/env.ts          minimal .env loader (copy)
    db/connection.ts    pool + online/offline retry (copy, pool 3)
    db/config.ts        saved db-config.json (copy)
    db/schema.ts        teacher_sections + users.role migration
    services/job-lock.ts  GET_LOCK helper (copy)
    services/auth.ts    teacher login + teacher CRUD (pbkdf2, copy hashing)
    services/settings.ts  read bell-time keys from the settings table
    services/bell-times.ts flag computation (copy)
    services/badges.ts  recomputeStudent port + badge reads + leaderboard
    services/sections.ts teacher↔section mapping
    services/attendance.ts roster, today stats, student day, manual check-in
    services/reports.ts per-student/per-section/absentee/tardiness/register builders
    services/export-data.ts  pure generators (CSV text / XLSX buffer / print HTML)
    services/export.ts  desktop exports: dialog pick + write (uses export-data)
  server/
    index.ts            web portal: Node HTTP server (no Electron) — sessions,
                        /api/rpc dispatch (same TeacherApi contract), /api/export
                        downloads, static serving of dist/ with portal-mode flag.
                        Auto-started by electron/main.ts; also standalone via
                        `npm run portal`
  src/
    main.tsx  App.tsx  styles.css
    lib/api.ts          bridge client + light in-memory mock (browser preview)
    lib/http-api.ts    portal client: RPC over POST /api/rpc + export downloads
    components/ConnectDbDialog.tsx
    screens/ LoginScreen · DashboardScreen · RosterScreen · ExcusesScreen ·
             ReportsScreen · BadgesScreen · TeachersScreen
```

## 7. Web portal (no-install access for teachers / department heads)

The same app is served as a **web portal**: a plain Node HTTP server
(`server/index.ts`) reuses every backend service against the shared MySQL
database, and the existing React renderer is served from `dist/` with a
`window.__TAPIN_PORTAL__` flag that switches its API client from IPC to HTTP.
No Electron, no install on the teacher's laptop — they open
`http://<server-ip>:4000` and sign in.

- **Auto-starts with the desktop app**: `electron/main.ts` calls
  `startPortal()` on launch (and `stopPortal()` on quit), so run the app on
  one machine with DB access and the portal is automatically available on the
  LAN. `PORTAL_ENABLED=0` or a busy port disables it without crashing the app.
  It can also run standalone: `npm run portal`.
- **RPC**: `POST /api/rpc` `{ method, params }` → `{ result }` / `{ error }`,
  mirroring the `TeacherApi` contract 1:1. `login`, `countTeachers`,
  `getStatus`, `getDbConfig` are public; everything else requires a session.
- **Sessions**: httpOnly `SameSite=Lax` cookie (default 12 h). The server's
  session identity is authoritative — the client never supplies its own actor
  for teacher management (dept-head scoping still enforced server-side).
  Sign-in rate-limited per IP (10 / 15 min).
- **Exports**: `POST /api/export` streams CSV / XLSX as browser downloads;
  PDF opens a print-ready HTML page (auto-print dialog → Save as PDF), since
  a plain Node server has no headless printer.
- **Desktop stays**: the Electron app is untouched and still works; the portal
  is an additional way in. The Connect-to-database dialog is hidden in portal
  mode (the server reads `DB_*` from its own `.env`).

## 8. Security

- Same hardening as TapIn School: `contextIsolation: true`, `sandbox: true`,
  `nodeIntegration: false`, narrow `contextBridge`, no DevTools in packaged
  builds, no app menu, blocked context menus.
- Passwords hashed with pbkdf2 (same format as the kiosk, so a teacher could
  later be promoted by an admin without a hash migration).
- Teacher accounts are scoped by the app's own queries: rosters, excuses,
  badges and reports only ever touch the sections mapped to the signed-in
  teacher. Teacher management is dept-head-only and further scoped: a dept
  head sees only the teachers of their own sections (plus unassigned ones),
  can only assign their own sections, and their edits preserve other
  departments' mappings.

## 9. Out of scope for v1 (later)

- Email/SMS notifications from the teacher app (kiosk owns those).
- Editing student master data (name/section/photo) — that stays in the kiosk admin.
- Attendance-log correction with audit trail (kiosk admin feature).
- Multi-campus tenancy, offline write-behind queue, auto-update/licensing.

## 10. Build & run

```bash
npm install
cp .env.example .env        # point DB_HOST/DB_USER/DB_PASSWORD at the school server
npm run dev                 # Vite dev server + Electron
npm run build               # typecheck happens here via tsc (renderer + electron)
npm run typecheck           # or run it alone
npm run dist                # Windows installer (electron-builder, NSIS)

# Web portal — the desktop app serves it automatically when running. For a
# standalone server (no Electron window) on any always-on machine that can
# reach MySQL:
npm run portal              # build + serve on PORT (default 4000)
# then open http://<this-machine-ip>:4000 from any laptop on the LAN
```

Dev flow mirrors TapIn School: `npm run dev` (Vite on port 5174 + Electron).
The app also opens in a plain browser (`npx vite`) with a small in-memory mock
so the UI can be previewed without MySQL. For portal dev, run the server
(`npm run start:portal`) and open `http://127.0.0.1:5174/?portal` (Vite proxies
`/api` to the server).
