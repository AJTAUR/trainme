# TrainMe Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A single-user, mobile-first workout PWA (Home Screen web app on iPhone) with local-first workout runs, a free exercise bank with form visuals, and a streak that survives schedule changes.

**Architecture:** Next.js App Router on Vercel with Neon Postgres via Drizzle. Pure TypeScript modules (units, schedule, streak, timers) carry all rules and are built test-first; UI and API routes call them. Active workouts live in IndexedDB and flush to the server through an idempotent upsert-by-UUID endpoint.

**Tech Stack:** Next.js + TypeScript + Tailwind, Drizzle + Neon Postgres, Vitest (+ PGlite for DB tests), `idb`, `jose` + `bcryptjs`, `web-push`, Upstash QStash, Playwright (smoke only).

**Spec:** `docs/superpowers/specs/2026-12-09-trainme-design.md` (v4, approved)

## Global Constraints

- Mobile-first: tap targets >= 44px, primary actions in the bottom thumb zone, safe-area insets respected, numeric keypad inputs (`inputMode="decimal"`), no hover dependence. Desktop = centered phone-width column.
- Five bottom tabs: Home, Workout, Library, History, Settings.
- Units: default `lb`; switchable to `kg`; whole numbers by default, owner may type decimals; history rows store the weight and unit they were entered in.
- lb->kg rounding: kg = lb/2.2046, then nearest step by the kg result: <5 step 1; 5..<20 step 2; >=20 step 5. kg->lb: lb = kg*2.2046, then <20 step 1; >=20 step 5.
- Streak: credited to the local date a session **started** (owner's timezone); only today-or-future schedule edits; past versions/overrides immutable; two sessions on a day = one credit; unscheduled-day session = bonus.
- Completed = explicitly finished with >= 1 logged set; otherwise abandoned (never counts).
- Timers are timestamp-based (`endsAt - now`), never decrementing counters. Rest timer default 60s, OFF by default; controls skip, +15s, -15s.
- Screen Wake Lock requested at workout start, re-requested on `visibilitychange`, fallback hidden muted looping video, warning if both fail.
- Single user, no registration route, bcrypt, signed httpOnly secure cookie with expiry and logout, login rate limiting, secrets only in env vars. Owner login: `ajinkyadhopaokar@gmail.com` (password set by owner at seed time, never committed).
- Exercise data pinned to a commit SHA of `yuhonas/free-exercise-db`, not a moving branch. Cost target $0/month. Never ship MoveKit/RepDB/ExerciseDB media.

## Review Focus

1. Session started 11:50 PM Thu and finished after midnight -> credited to Thursday (test in Task 3).
2. The same set/session synced twice (retry after timeout) -> exactly one row (Task 9).
3. Day boundaries across a DST change and a changed phone timezone -> dates computed from the stored session timezone, not the device's current one (Task 3).
4. Owner types a decimal weight (22.5) and then switches units -> result is a whole number, typed value untouched until switch (Task 2).
5. Wake lock refused / notification permission denied / exercise image 404 -> visible warning or placeholder, no crash, timer still correct on resume (Tasks 7, 10, 14).

---

### Task 1: Scaffold, PWA shell, tooling

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `tailwind.config.ts`, `vitest.config.ts`, `src/app/layout.tsx`, `src/app/manifest.ts`, `src/components/TabBar.tsx`, `public/icons/*` (original icon, 180/192/512), `.env.example`, `.gitignore`
- Test: `src/app/manifest.test.ts`

**Interfaces:**
- Produces: `TabBar` (fixed bottom, 5 tabs, 44px+ targets, safe-area padding); manifest with `display: "standalone"`, `start_url: "/"`, apple-touch-icon in layout metadata.

- [ ] **Step 1:** Scaffold Next.js (App Router, TS, Tailwind, ESLint); add Vitest. Run `npm test` -> passes with zero tests.
- [ ] **Step 2: Write failing test** `manifest.test.ts`: `manifest().display === "standalone"` and icons include a 512x512 entry.
- [ ] **Step 3:** Implement `src/app/manifest.ts`, layout with `viewport-fit=cover`, `apple-mobile-web-app-capable`, apple-touch-icon, and `TabBar` linking `/`, `/workout`, `/library`, `/history`, `/settings` (stub pages).
- [ ] **Step 4:** `npm test` passes; `npm run build` succeeds.
- [ ] **Step 5:** Commit `feat: scaffold PWA shell`.

### Task 2: Unit conversion (pure)

**Files:** Create `src/lib/units.ts`; Test `src/lib/units.test.ts`

**Interfaces:**
- Produces: `type Unit = "lb"|"kg"`; `convertWeight(value: number, from: Unit, to: Unit): number`; `parseWeightInput(raw: string): number | null`.

- [ ] **Step 1: Failing tests:** `convertWeight(v,"lb","kg")` for 5->2, 10->5, 15->6, 20->10, 25->12, 45->20, 135->60, 225->100; `convertWeight(v,"kg","lb")` for 10->20, 20->45, 60->130; `convertWeight(22.5,"lb","kg") === 10` (decimal input -> whole); same-unit returns the input unchanged; `parseWeightInput("22.5") === 22.5`, `parseWeightInput("abc") === null`, `parseWeightInput("-5") === null`.
- [ ] **Step 2:** Run, confirm FAIL.
- [ ] **Step 3:** Implement per Global Constraints rounding steps (step chosen from the converted kg/lb value, `Math.round(x/step)*step`).
- [ ] **Step 4:** Run, confirm PASS. **Step 5:** Commit.

### Task 3: Schedule resolution and streak engine (pure)

**Files:** Create `src/lib/schedule.ts`, `src/lib/streak.ts`; Test `src/lib/schedule.test.ts`, `src/lib/streak.test.ts`

**Interfaces:**
- Produces:
  - `type ScheduleVersion = { effectiveFrom: string; weekdays: number[] }` (dates `YYYY-MM-DD`, 0=Sun)
  - `type Override = { date: string; scheduled: boolean }`
  - `type CompletedSession = { id: string; startedAt: string; timezone: string }` (ISO instant)
  - `isScheduled(date: string, versions: ScheduleVersion[], overrides: Override[]): boolean`
  - `localDate(startedAt: string, timezone: string): string`
  - `validateScheduleChange(change: { date: string }, today: string): { ok: boolean; reason?: string }`
  - `computeStreak(i: { today: string; versions: ScheduleVersion[]; overrides: Override[]; sessions: CompletedSession[] }): { current: number; longest: number; total: number; daysSinceLastMiss: number | null; bonus: number }`

- [ ] **Step 1: Failing schedule tests** with versions `[{2026-12-01,[0,2,4]},{2026-12-15,[1,3,5]}]`: `2026-12-08` (Tue) true; `2026-12-13` (Sun) true; `2026-12-14` (Mon, before v2) false; `2026-12-15` (Tue, v2) false; `2026-12-16` (Wed) true; override `{2026-12-17 (Thu), true}` makes Thu scheduled; override `{2026-12-16,false}` unschedules it; a date before the first version is unscheduled. `validateScheduleChange({date:"2026-12-08"},"2026-12-09").ok === false`; today and future ok.
- [ ] **Step 2: Failing streak tests** (today `2026-12-09`): all of Dec 1/3/6/8 completed -> current 4, longest 4, total 4; missing Dec 6 -> current 1, daysSinceLastMiss from Dec 6; today scheduled but not done -> not a miss, not counted; two sessions one day -> one credit; session on unscheduled Monday -> `bonus` 1, streak unchanged; moving a workout (remove old date override, add new) before its day ends -> no miss; changing weekly pattern to v2 does not alter the already-computed Dec 1-8 result; **Review Focus 1:** session `startedAt "2026-12-04T04:50:00Z"` in `America/New_York` -> `localDate === "2026-12-03"` and credits Thursday; **Review Focus 3:** `localDate("2026-11-01T05:30:00Z","America/New_York")` is `2026-11-01` across the DST fall-back day, and a session logged with timezone `America/Los_Angeles` keeps its own local date even when evaluated alongside NY sessions.
- [ ] **Step 3:** Run, confirm FAIL.
- [ ] **Step 4:** Implement with `Intl.DateTimeFormat` for local dates and date-only arithmetic (no `Date` local-time math). A scheduled past date is a miss iff no session has that `localDate`.
- [ ] **Step 5:** Run, confirm PASS. **Step 6:** Commit.

### Task 4: Database schema and test harness

**Files:** Create `src/db/schema.ts`, `src/db/client.ts`, `drizzle.config.ts`, `src/db/testDb.ts`; Test `src/db/schema.test.ts`

**Interfaces:**
- Produces Drizzle tables: `users`, `settings` (units, timezone, restDefaultSec=60, autoRest=false), `exerciseBank` (id, name, primaryMuscles, secondaryMuscles, equipment, category, instructions, imagePaths, mediaUrl, sourceSha), `workoutTemplates`, `workoutTemplateItems`, `scheduleVersions`, `scheduleOverrides`, `sessions` (id uuid PK, status `active|paused|completed|abandoned`, startedAt, endedAt, pausedMs, timezone, receivedAt, updatedAt), `sessionExercises` (id uuid, sessionId, position, snapshot jsonb, trackingType `weighted_reps|bodyweight_reps|timed|distance|assisted`, replacedFrom), `sessionSets` (id uuid, sessionExerciseId, setNumber, targetReps/targetWeight, actualReps/actualWeight, unit, durationSec, distance, completedAt, note, updatedAt), `pushSubscriptions` (added beyond spec for Task 14), `loginAttempts`.
- `getDb(): Db` (Neon in prod); `createTestDb(): Promise<Db>` (PGlite, migrations applied).

- [ ] **Step 1: Failing test:** `createTestDb()` then inserting a session + exercise + set and reading them back returns equal rows; inserting a second session with the same id via `onConflictDoUpdate` leaves one row.
- [ ] **Step 2:** Run, FAIL. **Step 3:** Write schema, generate migration (`drizzle-kit generate`), implement clients. **Step 4:** PASS. **Step 5:** Commit.

### Task 5: Auth, login rate limiting, seed script

**Files:** Create `src/lib/auth.ts`, `src/app/login/page.tsx`, `src/app/api/login/route.ts`, `src/app/api/logout/route.ts`, `src/middleware.ts`, `scripts/seed-user.ts`; Test `src/lib/auth.test.ts`

**Interfaces:**
- Produces: `hashPassword(pw: string): Promise<string>`; `verifyPassword(pw, hash): Promise<boolean>`; `createSessionToken(userId: string): Promise<string>` (jose HS256, 30-day exp); `verifySessionToken(t: string): Promise<{userId: string} | null>`; `checkLoginAllowed(db, key: string, now: Date): Promise<boolean>` (blocks after 5 failures in 15 min); middleware redirects unauthenticated requests (except `/login`, `/api/login`, `/api/push/fire`, assets) to `/login`.

- [ ] **Step 1: Failing tests:** hash/verify round trip, wrong password false; expired token -> null; tampered token -> null; 6th failed attempt in 15 min -> `checkLoginAllowed` false, allowed again after 15 min; no `/register` route exists.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; cookie flags `httpOnly`, `secure`, `sameSite=lax`. Seed script reads `OWNER_EMAIL` (defaults to `ajinkyadhopaokar@gmail.com`) and prompts for the password at the terminal. **Step 4:** PASS. **Step 5:** Commit.

### Task 6: Exercise import and Library screen

**Files:** Create `exercise-db.lock.json`, `scripts/import-exercises.ts`, `src/lib/exerciseMedia.ts`, `src/app/api/exercises/route.ts`, `src/app/library/page.tsx`, `src/components/ExerciseCard.tsx`; Test `src/lib/exerciseMedia.test.ts`, `scripts/import-exercises.test.ts`

**Interfaces:**
- Produces: `imageUrls(paths: string[], sha: string): string[]` (`https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@<sha>/exercises/<path>`); `GET /api/exercises?q&muscle&equipment` -> `ExerciseSummary[]`; `ExerciseSummary = { id, name, primaryMuscles, equipment, imageUrls, mediaUrl }`.

- [ ] **Step 1:** Look up the current HEAD SHA of `yuhonas/free-exercise-db`, write it to `exercise-db.lock.json`, read `LICENSE.md` at that SHA and record its license name in the lock file (launch check from the spec).
- [ ] **Step 2: Failing tests:** `imageUrls(["Bench/0.jpg","Bench/1.jpg"],"abc")` returns the two pinned jsDelivr URLs; importing a 3-exercise fixture inserts 3 rows with `sourceSha` set; re-running the import inserts no duplicates.
- [ ] **Step 3:** Implement import (fetch `dist/exercises.json` at the pinned SHA, upsert by id). **Step 4:** Library screen with search box, muscle and equipment filters, mobile card list. **Step 5:** PASS; commit.

### Task 7: Exercise media component with fallbacks

**Files:** Create `src/components/ExerciseMedia.tsx`; Test `src/components/ExerciseMedia.test.tsx`

**Interfaces:**
- Consumes: `ExerciseSummary` (Task 6). Produces: `<ExerciseMedia exercise={ExerciseSummary} />`.

- [ ] **Step 1: Failing tests:** `mediaUrl` set -> renders `<video>`/`<img>` for it; 2 images -> two stacked images with alternating opacity class (crossfade loop); 1 image -> single static image; 0 images -> placeholder showing name and primary muscle; **Review Focus 5:** firing `onError` on an image falls back to the placeholder instead of a broken icon.
- [ ] **Step 2:** FAIL. **Step 3:** Implement (CSS animation crossfade, `playsInline muted loop` for video). **Step 4:** PASS; commit.

### Task 8: Templates and workout builder

**Files:** Create `src/app/api/templates/route.ts`, `src/app/api/templates/[id]/route.ts`, `src/app/templates/page.tsx`, `src/app/templates/[id]/page.tsx`; Test `src/app/api/templates/route.test.ts`

**Interfaces:**
- Produces: `TemplateItem = { exerciseId: string; trackingType: TrackingType; sets: number; reps?: number; weight?: number; unit: Unit; durationSec?: number }`; `GET/POST /api/templates`, `PUT/DELETE /api/templates/:id`; `convertTemplatesUnit(db, to: Unit): Promise<void>` using `convertWeight` (Task 2) on template weights only.

- [ ] **Step 1: Failing tests:** create a template with 2 items and read it back in order; `convertTemplatesUnit(db,"kg")` turns a 20 lb item into 10 kg and leaves `sessionSets` rows untouched. **Step 2:** FAIL. **Step 3:** Implement routes + builder UI (add from library, reorder, edit sets/reps/weight/duration). **Step 4:** PASS; commit.

### Task 9: Local-first store and idempotent sync

**Files:** Create `src/lib/sync/localStore.ts`, `src/lib/sync/queue.ts`, `src/app/api/sync/route.ts`, `src/lib/sync/applySync.ts`; Test `src/lib/sync/applySync.test.ts`, `src/lib/sync/queue.test.ts`

**Interfaces:**
- Produces:
  - `type SyncBatch = { sessions: SessionRow[]; sessionExercises: SessionExerciseRow[]; sets: SessionSetRow[] }` (all with client UUIDs and `updatedAt`)
  - `applySync(db: Db, batch: SyncBatch, receivedAt: Date): Promise<void>` (upsert by id; keep the row with the newer `updatedAt`; set `receivedAt`)
  - `localStore`: `saveSet(set)`, `saveSession(s)`, `loadActiveSession(): Promise<ActiveWorkout | null>` (IndexedDB via `idb`; calls `navigator.storage.persist()` once)
  - `queue`: `enqueue(batch)`, `flush(post: (b: SyncBatch) => Promise<void>): Promise<void>` with exponential backoff; failures stay queued.

- [ ] **Step 1: Failing tests:** **Review Focus 2:** `applySync` twice with the same set id leaves one row; an older `updatedAt` does not overwrite a newer row; original `completedAt` preserved while `receivedAt` is set separately; `flush` with a failing `post` keeps the item queued and succeeds on retry without duplication.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS; commit.

### Task 10: Timers and wake lock

**Files:** Create `src/lib/timer.ts`, `src/lib/wakeLock.ts`, `src/hooks/useTimer.ts`; Test `src/lib/timer.test.ts`, `src/lib/wakeLock.test.ts`

**Interfaces:**
- Produces: `startTimer(durationSec: number, now: number): Timer` with `Timer = { endsAt: number }`; `remainingMs(t: Timer, now: number): number` (clamped >= 0); `adjust(t: Timer, deltaSec: number): Timer`; `elapsedMs(startedAt: number, pausedMs: number, now: number): number`; `acquireWakeLock(): Promise<{ held: boolean; method: "api"|"video"|"none"; release(): void }>`.

- [ ] **Step 1: Failing tests:** `remainingMs` computed from `endsAt` is correct after a simulated 5-minute gap (no ticks), clamps to 0 after expiry; `adjust(t,+15)`/`-15`; `elapsedMs` excludes `pausedMs`; **Review Focus 5:** with `navigator.wakeLock.request` rejecting, `acquireWakeLock()` falls back to `"video"`; with both unavailable returns `method:"none", held:false` (UI shows warning); wake lock is re-requested when `visibilitychange` fires visible.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS; commit.

### Task 11: Workout runner screen

**Files:** Create `src/app/workout/page.tsx`, `src/components/workout/{ExercisePanel,SetRow,SwapSheet,FinishBar,RestTimer}.tsx`, `src/lib/workout/session.ts`; Test `src/lib/workout/session.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 7, 9, 10. Produces (pure, in `session.ts`): `startSession(template, now, tz): ActiveWorkout`; `logSet(w, exerciseId, set): ActiveWorkout`; `swapExercise(w, position, newExercise): ActiveWorkout` (keeps position and completed sets, sets `replacedFrom`, new exercise inherits target sets/reps, never mutates the template); `finish(w, now): ActiveWorkout` (`completed` if >= 1 set else `abandoned`); `abandon(w, now)`; `previousPerformance(history, exerciseId): SetSummary[]`.

- [ ] **Step 1: Failing tests:** swap Cable Fly -> Dumbbell Fly keeps position 3, keeps completed sets, `replacedFrom` set, template object unchanged; finish with zero sets -> `abandoned`; finish with one set -> `completed`; editing actual reps/weight leaves target values intact; `previousPerformance` returns last session's sets for that exercise; a session stale > 12 h active is classified abandoned on load.
- [ ] **Step 2:** FAIL. **Step 3:** Implement pure functions, then UI: whole workout without leaving the screen, big Complete Set / Finish buttons at the bottom, previous vs target shown per exercise, timed exercises show a countdown (`useTimer`), optional rest timer only when enabled in settings, wake lock on while active, "screen stays on" indicator. Every change writes to `localStore` then `queue`.
- [ ] **Step 4:** PASS; commit.

### Task 12: Home, schedule editing, History

**Files:** Create `src/app/page.tsx`, `src/app/history/page.tsx`, `src/app/api/schedule/route.ts`, `src/components/{StreakCard,WeekStrip,HistoryCalendar}.tsx`; Test `src/app/api/schedule/route.test.ts`

**Interfaces:**
- Consumes: Task 3. Produces: `POST /api/schedule` with `{ weekdays?: number[]; override?: Override }` -> creates a new `ScheduleVersion` effective today (never earlier) or an override; rejects past dates via `validateScheduleChange`; `GET /api/streak` -> `computeStreak` result.

- [ ] **Step 1: Failing tests:** posting a past override -> 400; posting new weekdays creates a version with `effectiveFrom === today` and leaves earlier versions byte-identical; deleting a completed session lowers `total` and recomputes `current`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; Home shows today's workout (Start button), current/longest streak, days since last miss, total, week strip with tap-to-move for today/future days. History = list with duration, status badge, plus calendar. **Step 4:** PASS; commit.

### Task 13: Settings, unit switch, export

**Files:** Create `src/app/settings/page.tsx`, `src/app/api/settings/route.ts`, `src/app/api/export/route.ts`; Test `src/app/api/export/route.test.ts`, `src/app/api/settings/route.test.ts`

**Interfaces:**
- Produces: `PUT /api/settings { units?, timezone?, restDefaultSec?, autoRest? }`; switching `units` calls `convertTemplatesUnit` (Task 8) after the UI shows a warning that round trips may not return the original number; `GET /api/export` -> JSON `{ templates, sessions (with exercises and sets), scheduleVersions, scheduleOverrides, settings, streak }`.

- [ ] **Step 1: Failing tests:** **Review Focus 4:** a template at 22.5 lb switched to kg stores a whole number; session set rows keep their original unit after the switch; export contains every session with its exercise snapshots and `unit` fields and no password hash. **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS; commit.

### Task 14: Timed-set push alerts

**Files:** Create `src/lib/push.ts`, `public/sw.js`, `src/app/api/push/subscribe/route.ts`, `src/app/api/push/schedule/route.ts`, `src/app/api/push/fire/route.ts`, `src/components/EnableNotifications.tsx`; Test `src/lib/push.test.ts`

**Interfaces:**
- Produces: `POST /api/push/schedule { setId, endsAt }` publishes a QStash message with `notBefore = endsAt`; `POST /api/push/fire` (verifies QStash signature) loads the set and sends nothing if it is already completed/cancelled; `shouldSend(set: { completedAt: string | null; cancelled: boolean }): boolean`; `POST /api/push/cancel { setId }`.

- [ ] **Step 1: Failing tests:** `shouldSend` false when completed or cancelled, true otherwise; `fire` with an invalid signature -> 401; **Review Focus 5:** with notification permission denied, `EnableNotifications` shows an explanatory message and the timed set still runs with in-app sound.
- [ ] **Step 2:** FAIL. **Step 3:** Implement with `web-push` + VAPID env vars; service worker shows the notification. **Step 4:** PASS; commit.

### Task 15: Deploy and on-device verification

**Files:** Create `docs/deploy.md`, `e2e/smoke.spec.ts`

- [ ] **Step 1:** Playwright smoke: log in with a seeded test user, open Library and see >= 1 exercise, start a template workout, log a set, finish, see it in History (run against a local build with PGlite/test DB).
- [ ] **Step 2:** In `docs/deploy.md`, document env vars (`DATABASE_URL`, `SESSION_SECRET`, `OWNER_EMAIL`, VAPID keys, QStash keys), Neon setup, `drizzle-kit migrate`, `seed-user`, `import-exercises`, Vercel deploy, and the iPhone checklist: Add to Home Screen; screen does not auto-lock for 5 min during a workout; manual lock then unlock shows correct timer; airplane-mode set logging then reconnect with no duplicates; timed-set notification arrives while locked; credits link for the exercise dataset appears in Settings.
- [ ] **Step 3:** Deploy to Vercel, run the checklist on the owner's iPhone, record results in `docs/deploy.md`.
- [ ] **Step 4:** Commit `docs: deploy and device checklist`.
