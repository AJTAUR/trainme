# TrainMe: personal workout buddy (design)

Status: DRAFT, awaiting owner approval. Date: 2026-12-09.

## Intent and why
A single-user workout app the owner uses on iPhone in place of Trainwell. It runs
a workout, shows form visuals, times exercises, lets the owner edit reps/weights
or swap exercises on the fly, and holds them accountable with a streak. There is
no coach and no other users. UI is *similar in feel* to Trainwell (mobile-first,
big cards, one-handed use), not a copy. No Trainwell images, logos, or text.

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
- "Completed" = session finished with at least one logged set.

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
- [call] Active workout state kept in localStorage and synced to the server after
  each set when online and at finish, so a dropped connection loses nothing.
- [call] PWA: manifest, apple-touch-icon, standalone display, small service
  worker caching the app shell.
- [call] Data model: exercise, workout_template (+ items with target sets/reps/
  weight/duration), schedule_pattern, schedule_override, session (started_at,
  ended_at, paused_ms), session_set (exercise, reps, weight, duration),
  settings (timezone, units).
- [call] Timers: rest timer between sets (default 60s, editable) and a countdown
  for timed exercises, both computed from timestamps.
- [call] Streak computed on read from schedule + sessions (no cron needed).
- [call] Units default lb, switchable to kg. Original visual design.

## Left to the builder
Exact screens and styling, component structure, test setup, exercise-media
override mechanism (e.g., a `media_url` column), seed/import script details.

## Open items for the owner
1. The actual workouts to preload (templates per day), or start with an empty
   builder and create them in-app?
2. Units: lb or kg?
3. Email to seed as the login (password set at seed time, never committed).
