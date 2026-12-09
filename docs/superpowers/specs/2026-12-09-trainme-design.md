# TrainMe: personal workout buddy (design)

Status: DRAFT v4, awaiting owner approval. Date: 2026-12-09.

## Intent and why
A single-user workout app the owner uses on iPhone in place of Trainwell. It runs
a workout, shows form visuals, times exercises, lets the owner edit reps/weights
or swap exercises on the fly, and holds them accountable with a streak. There is
no coach and no other users. UI is *similar in feel* to Trainwell (mobile-first,
big cards, one-handed use), not a copy. No Trainwell images, logos, or text.

## Mobile-first (owner decision)
Designed for an iPhone held in one hand, used as a Home Screen web app. Desktop
is secondary: a centered phone-width column is acceptable. Rules: tap targets
at least 44px, primary actions in the thumb zone (bottom of screen), no hover
dependence, safe-area insets respected (notch/home bar), numeric keypads for
reps/weight, no pinch-zoom surprises, large timer readouts visible at arm's length.

## Units (owner decision)
- Default pounds. Switchable to kilograms in settings at any time.
- Whole numbers only by default. The owner can type a decimal manually if needed.
- Switching units converts saved workout templates once, using the rounding
  rule below so values stay gym-realistic (20 lb reads as 10 kg, not 9.09).
- Rounding rule (owner chose "rule C"; exact steps corrected after the choice):
  - lb -> kg: convert (lb / 2.2046), then round to the nearest step by the
    kg result: under 5 kg step 1; 5 to under 20 kg step 2; 20 kg and up step 5.
    Checks: 5 lb -> 2, 10 -> 5, 20 -> 10, 25 -> 12, 45 -> 20, 135 -> 60, 225 -> 100.
  - [call] kg -> lb: convert (kg * 2.2046), then round: under 20 lb step 1;
    20 lb and up step 5. Checks: 10 kg -> 20 lb, 20 kg -> 45 lb, 60 kg -> 130 lb.
  - Results are whole numbers. Owner can still type decimals manually.
- [call] Every logged set stores the weight and the unit it was entered in, so
  history never drifts or gets re-rounded. Only templates/targets convert.
- [call] Switching back converts again from the current values; a round-trip may
  not return the original number. The app warns about this before switching.

## Goals
1. Run a workout: ordered exercises, sets/reps/weight, timers for timed
   exercises and for rest, edit any value, swap an exercise mid-workout.
2. Exercise bank: searchable/filterable (muscle, equipment) from free-exercise-db.
3. Form visuals per exercise: looped two-photo crossfade by default; optional
   per-exercise MP4/GIF the owner supplies later.
4. Streak, saved server-side (see Streak rules).
5. Total workout time per session (start to finish, excluding paused time) and
   history of sessions.
6. Installable on iPhone (Add to Home Screen); works as a normal website too.
7. Login: owner's email + standalone password. No sign-up page.

## Non-goals
- Coach/client features, payments, multi-user, social, sharing.
- AI workout generation, wearable/HealthKit integration, native iOS app.
- Push notifications (possible later; needs Home Screen install).

## Anti-goals (failure even if it "works")
- Streak that can be gamed after the fact (retroactive rescheduling).
- Lost workout data because of a dropped connection mid-session.
- Timers that drift or stop when the iPhone screen dims.
- Shipping media we have no license for.

## Streak rules (decided by owner)
- Schedule = a default weekly pattern (currently Sun, Tue, Thu, sometimes Fri)
  plus per-date overrides. The owner can add, remove, or move any *today-or-future*
  workout day.
- A scheduled day is **missed** if its date ends (owner's timezone) with no
  completed workout. A miss resets the streak to 0.
- Rest days (not scheduled) never affect the streak.
- Rescheduling must happen before the day ends. Moving today's workout to a
  future date is allowed; editing past days is not.
- Streak = consecutive scheduled workouts completed since the last miss.
  Also shown: days since last miss, longest streak, total workouts.
- Extra unscheduled workouts are logged as bonus; they do not change the streak.
  (Owner's call to revisit.)
- "Completed" = session explicitly finished with at least one logged set.
  Stopped/discarded or stale sessions are "abandoned": kept in history, never count.

## Schedule versioning (v4)
- Schedule = versions (effective_from date + weekdays) plus per-date overrides.
  Streak math for any past date uses the version in force on that date.
- Changing the weekly pattern only creates a version effective today or later.
  Past versions and past overrides are immutable.
- A completed session is credited to the local date it was **started** (my call:
  a 11:50 PM start that ends after midnight still counts for that day).
- Two sessions on one scheduled day = one credit. Session on a rest day = bonus.
- Deleting a completed session recomputes streak from remaining sessions.
- Shown: current streak, longest streak, total workouts, days since last miss.
  (Consecutive scheduled workouts, not consecutive calendar days.)

## Offline sync (v4)
- Active workout persisted in IndexedDB; call navigator.storage.persist() on first
  run. The server is the long-term source of truth.
- Every session, session_exercise and set gets a client-generated UUID. Server
  writes are upserts by UUID, so a retry can never duplicate a set.
- Writes go to IndexedDB first, then a pending queue flushes when online
  (retry with backoff). Conflict rule: last write wins by updated_at (one user).
- Store local completion timestamp, server received_at, and timezone. Streak uses
  the local timestamp. Client clocks are trusted (single user; accepted risk).
- [call] No separate sync_events table: the pending queue lives in IndexedDB.

## Data model (v4)
users; settings (units, timezone, rest default, auto-rest); exercise_bank
(primary/secondary muscles, equipment, category, instructions, image refs,
media_url override, source commit SHA); workout_templates + items;
schedule_versions; schedule_overrides; sessions (status active/paused/completed/
abandoned, started_at, ended_at, paused_ms, timezone, synced_at);
session_exercises (snapshot of name/muscles/media at time of workout, tracking
type, `replaced_from` for in-session swaps); session_sets (id, set_number,
target reps/weight, actual reps/weight, unit, duration, distance, completed_at, note).
- Tracking types in schema: weighted_reps, bodyweight_reps, timed, distance,
  assisted. v1 UI: weighted_reps, bodyweight_reps, timed. Others are schema-only.
- History reads session_exercises snapshots, never the live exercise bank.

## Workout screen behaviours (v4)
- Swap: search/filter bank by muscle and equipment, keep position and completed
  sets, new exercise inherits target sets/reps as editable defaults, applies to
  this session only; offer "update template too" as an explicit choice.
- Previous performance (promoted to v1, cheap and high value): each exercise
  shows last session's sets and weights next to today's targets.
- Rest timer (optional, off by default): auto-start after a set (toggle), skip, +15s, -15s, per-exercise
  override, default 60s. Timers are `end_timestamp - now`, recomputed on resume.
  Wake Lock is best-effort, not relied on.
- Media fallback: 2 images crossfade -> 1 image static -> placeholder (name +
  muscle) -> owner media_url if set. Exercise data pinned to a commit SHA, not a
  moving branch. Verify the pinned revision's license text before launch.

## Screen lock behaviour (v4, owner decision)
- While the app is open, the phone must not auto-lock: request Screen Wake Lock
  when a workout starts; re-request on every visibilitychange (it is released
  whenever the page is hidden); release when the workout ends. Fallback if the
  API is refused or unsupported: a muted looping hidden video (NoSleep-style).
  Show a small "screen stays on" indicator, and a warning if both methods fail.
- When the owner locks the phone manually, JS is suspended. All timers (rest,
  exercise countdown, total workout time) are timestamp-based, so they are correct
  on unlock; nothing resets. A rest timer that ended while locked shows "rest done".
- Timed-set alert while locked (owner decision, in scope, built after the core
  app): when a timed exercise starts, the server schedules a Web Push for its end
  time. [call] Delayed job via Upstash QStash (free tier) calling an API route;
  the route skips sending if the set was already finished/cancelled. Needs Home
  Screen install and a notification-permission tap. In-app sound plays when open.
  Focus modes may suppress the notification (user setting, not ours).
- Non-timed exercises have no timer: the owner completes the set and presses
  Finish. [call] Rest timer exists but is OFF by default (toggle in settings).
- Must test on the owner's actual iPhone and iOS version before launch.

## Export and security (v4)
- Settings -> Export My Data: JSON of templates, history, schedule versions,
  settings, streak history. Also the real backup; hosted-DB restore is a bonus.
- bcrypt, signed httpOnly secure cookie with expiry + logout, no registration
  route, login rate limiting (DB counter, no extra service), env-var secrets.

## Screens (v4)
Bottom tab bar, five sections: Home (today, streak, week), Workout (full session
without leaving the screen), Library, History (list + calendar), Settings.

## Roadmap, not v1
Personal records, progressive-overload charts, body measurements, weekly summary,
custom exercise creation, push reminders.

## Constraints
- Hosting: Vercel. Data: hosted Postgres (free tier). Cost target $0/month.
- iPhone web limits: timers frozen on screen lock; no vibration API; sound only
  after a user gesture. Mitigation: timestamp-based timers + Wake Lock during a
  workout; sound cue.
- Media licensing: free-exercise-db is public domain. MoveKit/RepDB/ExerciseDB
  media is not free for production use; do not ship it.

## Approaches considered
| Option | Trade-off | Outcome |
|---|---|---|
| A. PWA on Vercel + hosted Postgres | Syncs, streak survives device loss, $0 | **Chosen by owner** |
| B. PWA, data only on phone | Simplest, but clearing Safari data loses the streak | Rejected |
| C. Native iOS app | Needs Mac, Xcode, $99/yr; no benefit for one user | Rejected |

Media sub-decision: free two-photo loop by default; per-exercise purchased
clips (MoveKit, ~$4.99 each) as opt-in override. Owner chose "try animations".

## Architecture (builder's call within these bounds; items marked [call] are my proposals)
- [call] Next.js (App Router) + TypeScript + Tailwind, deployed on Vercel.
- [call] Neon Postgres + Drizzle ORM.
- [call] Auth: one user row, bcrypt hash, signed httpOnly session cookie; seeded
  by script; no registration route.
- [call] Exercise bank seeded from free-exercise-db JSON into Postgres; images
  served from jsDelivr CDN of that repo (public domain), not copied into git.
- [call] Active workout state lives in IndexedDB (see Offline sync).
- [call] PWA: manifest, apple-touch-icon, standalone display, small service
  worker caching the app shell.
- [call] Data model: see Data model section.
- [call] Timers: rest timer between sets (default 60s, editable) and a countdown
  for timed exercises, both computed from timestamps.
- [call] Streak computed on read from schedule + sessions (no cron needed).
- [call] Units default lb, switchable to kg. Original visual design.

## Left to the builder
Exact screens and styling, component structure, test setup, exercise-media
override mechanism (e.g., a `media_url` column), seed/import script details.

## Open items for the owner
1. Preloaded workouts: owner will post his existing exercise sets later. Until
   then the app ships with an empty in-app builder. Owner will send current
   workouts later (video cannot be read reliably; text list or screenshots preferred).

Resolved: units default lb, kg switchable. Login email is the owner's Gmail
address (seeded by script; password set by owner at seed time, never committed).
