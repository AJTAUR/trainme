# TrainMe v2: redesign (2026-12-25) — design spec

Status: approved by the owner ("go all the way"). Supersedes the visual parts of v4; everything not mentioned here keeps working (auth, sync, streak engine, units, push).

## Why
The owner uses TrainMe on an iPhone (Home Screen web app) and showed a screen recording of the app he is replacing, with his real workouts. His complaints about v1: the UI is poor; on his phone the **top content is hidden under the status bar** and the **bottom menu is off position**. He wants an interface of the same quality and flow as the recording, his workouts loaded exactly, and a one-exercise-at-a-time player.

**Not a copy.** Same structure and flow, but an ORIGINAL look: own name (TrainMe), own colors, own icons, own copy. Never reuse the other app's logo, colors-as-brand, images, videos, illustrations or text. Exercise visuals come from the public-domain dataset (or the owner's own clips later).

## Design language (original)
Light theme only (no `dark:` variants; set `color-scheme: light`). System font (SF), 17px base, 28px/700 large titles. Tokens (CSS variables in globals.css, also exposed to Tailwind v4 `@theme`):
- bg `#F3F5F7`, surface `#FFFFFF`, ink `#101828`, muted `#667085`, line `#E4E7EC`
- primary `#0E4F55` (deep teal; CTA buttons, active tab), primary-ink `#FFFFFF`, accent `#12A594`
- streak/flame `#F97316`, success `#16A34A`, goal-card bg `#E6F4FA` / text `#0B4A6F`, note chip bg `#EEF2F6`, rest-note bg `#FFF6E0`
- radius 14/20/28px, soft shadows, 44px+ tap targets, 16px+ inputs.
Icons: a small inline-SVG set in `src/components/icons/` (today, workouts, progress, library, settings, close, chevron-right, check, flame, dumbbell, calendar, swap, list, pause, play, skip-back, download-done, plus). No icon fonts, no external assets.

## App shell (fixes the owner's two bugs)
- `html,body{height:100%;overflow:hidden;overscroll-behavior:none}`. The app is `div.app{position:fixed;inset:0;display:flex;flex-direction:column}` using `100dvh` fallbacks. Only the page body scrolls (`overflow-y:auto; -webkit-overflow-scrolling:touch; overscroll-behavior:contain`). Nothing relies on `position:fixed` against the scrolling document.
- Safe areas through CSS variables with an override hook: `--safe-top: env(safe-area-inset-top, 0px)`, `--safe-bottom: env(safe-area-inset-bottom, 0px)` (+ left/right). Tests simulate an iPhone by setting `--safe-top:59px; --safe-bottom:34px` on `:root`. Every screen's top bar adds `padding-top: var(--safe-top)`; every bottom bar adds `padding-bottom: var(--safe-bottom)`.
- `viewport: viewport-fit=cover`, `themeColor: #F3F5F7`, `appleWebApp.statusBarStyle: "default"` (opaque, dark text; content never sits under the clock), `colorScheme: "light"`.
- Tab bar: docked to the very bottom edge, full width, white with a 1px top hairline, 4 icon-only tabs (Today, Workouts, Progress, Library) on a 56px row plus `var(--safe-bottom)` padding below (the bar background extends through the home-indicator area); active tab = tinted pill + filled primary icon (28px icons). `.app` is `position:fixed; inset:0` (no `dvh`). Scroll content gets bottom padding so nothing hides behind it.
- Full-screen routes WITHOUT the tab bar use a `ScreenFrame`: top bar (close ✕ left, centered title, optional action right) and an optional fixed bottom action bar (primary CTA) — both safe-area aware. Used by workout preview, player, builder, setup, login.
- Settings is reached from the gear on Today (not a tab). Library stays a tab.

## Screens
1. **Today `/`** — header: avatar circle (initial of the email), streak chip (flame + current streak), gear → `/settings`. Goal card (text from settings `goal`, default "Be able to be more flexible and light"). Title "Today" (or the date when another day is selected) + calendar icon → `/progress`. Week strip: S M T W T F S, the selected day dark-filled; below it one circle per day: dumbbell icon if a workout is planned, green check/filled run bar if done, grey if rest. "To Do": today's planned workout card(s) (name, minutes, equipment icons, chevron → preview); "Move Workouts" pill button (existing move logic); empty state "No workouts scheduled today. Take time to rest and recharge."; when done: success card. First-run (no weekly plan) keeps the existing day-picker prompt, restyled.
2. **Workouts `/workouts`** — title; underlined tabs **Upcoming / Extras / Backups / Completed** with a one-line description each (own words). Upcoming: planned workouts for the next 14 days grouped by date headers ("Thursday, January 7"). Extras: `kind=extra` templates. Backups: `kind=backup`. Completed: finished sessions newest first (name, date, duration). Cards: name, "N mins", chevron → preview. Header actions: "New workout" and "Exercise library".
3. **Workout preview `/workouts/[id]`** (ScreenFrame, title = workout name) — **Equipment** list (derived: Bench, Cables, Dumbbells + heaviest weight in the workout, Machines, Barbell, Bodyweight) then **Workout preview**: for each section a small grey header (name) with a right-aligned pill "Repeats 3 x" when `repeats>1`; exercise rows: 56px thumbnail (ExerciseMedia first frame), bold name, one line per set ("10 reps with 100 lbs" / "15 reps" / "0:30"), optional note chip (speech-bubble icon + note), chevron → exercise detail sheet. Fixed bottom CTA "Start Workout". Overflow ⋯ menu: Edit, Duplicate, Delete, Schedule on…
4. **Player `/play`** (ScreenFrame without title bar; see Player).
5. **Progress `/progress`** — streak card (current, longest, total, days since last miss, bonus), month calendar (existing), recent sessions with duration, session detail (existing). Replaces History as the tab.
6. **Library `/library`** — existing search/filter restyled; tapping an exercise opens a detail sheet (big visual, muscles, equipment, instructions, "Add to a workout").
7. **Settings `/settings`** — existing sections restyled + "Your goal" text field.
8. **Workout builder `/templates/[id]`** — sections editor: add/rename/reorder sections, set "Repeats N x", add exercises to a section, per-set rows (reps+weight or seconds) with "+ set"/duplicate set, note per exercise, kind selector (Main / Extra / Backup), minutes (optional, else estimated).

## Data model changes (one new migration, 0006)
- `workout_templates`: `kind text not null default 'main' check in ('main','extra','backup')`, `duration_mins int null`, `notes text null`.
- `workout_template_items`: `section text not null default 'Workout'`, `section_position int not null default 0`, `section_repeats int not null default 1 check (>=1 and <=20)`, `note text null`, `sets_detail jsonb null` = array of `{reps?:number, weight?:number, unit?:'lb'|'kg', durationSec?:number}` (per-set targets). Existing columns (sets/reps/weight/unit/durationSec) stay; when `sets_detail` is null the old columns apply (backwards compatible, never break existing rows).
- `schedule_versions`: `assignments jsonb not null default '{}'` mapping weekday ("0".."6") → templateId (uuid string). `schedule_overrides`: `template_id uuid null`.
- `settings`: `goal text null`.
- Custom exercises: rows in `exercise_bank` with id prefix `custom_` (no images; owner media later). Add `POST /api/exercises/custom`.
- RLS: every new table needs RLS (none new here); new columns need nothing extra. Keep the "every table has RLS" test green.
- Session snapshot (no migration): each `session_exercises.snapshot` JSON gains `section`, `sectionPosition`, `sectionRepeats`, `setsPerRound`, `note`.

## Play queue (pure, tested)
`buildPlayQueue(sections)`: for each section in order, for round 1..repeats, for each item in order, for each set of that item → one step `{exerciseIndex, setIndex, round, kind: 'timed'|'reps', targets}`. For `repeats = 1` this plays all sets of one exercise consecutively; for supersets (`repeats>1`) it alternates exercises each round (A1 B1 A2 B2 A3 B3). The step list drives "Set k/n" for the CURRENT exercise instance (k counts that exercise's sets so far) and the overall progress.

## Player
One exercise step at a time, full screen, safe-area aware.
- Top band (state color): left = state text ("Press start", "Get ready", "Work", "Rest", "Done"), right = "Set k/n".
- Large visual area (ExerciseMedia crossfade) on a clean light background; exercise name (28px bold) with a **Swap** pill; below it the target line ("10 reps with 100 lbs" / "0:30") and a timer readout (timed: countdown; reps: elapsed/“Tap Done”).
- Bottom control row: ⏮ previous step, ⏸/▶ pause/resume (pauses timers and the workout clock), ☰ outline (bottom sheet listing all sections/exercises with progress; tap to jump), and the big primary **Start Set** button (becomes **Done**/**Next** during/after a set). Chevron to expand instructions.
- Flow: timed set → optional 5 s "Get ready" countdown (setting `getReadySec`, default 5, skippable by tapping Start) → countdown to 0 with beep → auto-advance to Rest (or next). Rep set → Start Set opens an editable reps/weight card (steppers prefilled with the target) → "Done" logs the actual values → Rest (default 60 s from settings; 0 disables) → next step. Previous restores the prior step. Last step → summary screen ("Workout complete", duration, sets, streak) → Finish saves. Quit (✕) asks Save & exit / Discard / Resume.
- Everything still persists through the existing local-first save+enqueue path; timed-set push scheduling keeps working; Wake Lock keeps the screen on; "Last time" for each exercise stays visible in the outline/details.

## Import of the owner's workouts
`POST /api/templates/import` (authenticated) accepts `{workouts:[{name, kind, durationMins, sections:[{name, repeats, items:[{exercise, sets:[{reps?,weight?,unit?,seconds?}], note?}]}]}], plan?:{assignments:{weekday:name}, goal?}}`. Server resolves each `exercise` name to `exercise_bank` (exact normalized match, else best token-overlap match above a threshold using a small synonym map, else creates a `custom_` exercise so the owner's naming is kept) and returns a per-exercise report `{given, matched, score, createdCustom}`. Idempotent by workout name (re-import updates). Applies `plan.assignments` to the current schedule version (creates the version effective today if none) and saves `settings.goal`.

## Phases (each ends deployable; each reviewed)
1. Shell, tokens, tab bar, safe areas, restyle existing screens to the new theme; fix the two owner-reported bugs. Deploy first.
2. Data model + APIs + import + builder + equipment derivation + play-queue util.
3. Screens: Today, Workouts (4 tabs), Preview, Progress, Library sheet, Settings goal, Move.
4. Player rewrite.
5. Import the owner's workouts into the live database, verify, deploy.

## Acceptance
- With `--safe-top:59px;--safe-bottom:34px` no text or control overlaps the notch/status area or the home indicator on any screen at 390×844 and 430×932; Playwright screenshots saved and viewed.
- No horizontal scroll anywhere; tap targets ≥ 44px; inputs ≥ 16px.
- All existing tests stay green; new logic is test-first; `npm run check:traces` clean; e2e passes (update selectors for the new UI).
- No Trainwell branding/assets/text anywhere; no `dark:` variants; no secrets or the owner's credentials in the repo.

## Addendum A (owner's second video, 2026-12-25): player details and nav
Owner asks: **icon-only bottom bar, smaller, bigger better icons** (done in Phase 1 via Phosphor icons). Player observations to implement in Phase 4 (own look, same behavior):
- Header band shows state + position: before start "Press start" / "Set 1/1"; for a repeating section a repeat glyph + round: "1/3 - Set 1/2" (round 1 of 3, set 1 of 2 within the round).
- Visual centered on white; below it, the target line with the numbers emphasized in the accent color ("**10** reps with **30** lbs" or "…lbs/side" for per-side loads), exercise name, an **Edit** pill (this exercise's sets, reps, weight for this workout), an elapsed/countdown timer, a **history** icon (last results chart/list) and a **heart** (favorite exercise).
- Bottom row: back, pause, outline, and the main button: **Start Set** for timed/not-started, **Complete Set** while a set is active. A chevron expands a second icon row: notes/chat, **info** (muscle diagram front/back with worked muscles highlighted + "Instructions & Tips"), collapse, player settings, rotate/fullscreen.
- Outline (list) = sections as grey headers with the round badge ("Superset A  1/3"), every exercise instance in play order with thumbnail, name, target line and an Edit pill; the current one highlighted in the accent color; tapping jumps there. Supersets repeat their rows per round exactly as they will be played (A, B, A, B, A, B).
- Player settings sheet: haptic feedback, 10-second warning for timed sets, auto-end set for timed sets, voice prompts (optional later), offline mode (ours is always local-first, so skip), units.
- Landscape is supported by the original; ours stays portrait-locked (skip).

## Addendum B: reference projects studied (ideas only; no code copied)
| Project | License | What we take |
|---|---|---|
| openweight (radupana/openweight) | open standard | Template vs log split (`targetReps/targetWeight` vs `reps/weight`), `unit` required with `weight`, `durationSeconds`, set `type` (working/warmup/dropset), RPE/RIR, namespaced extension fields. Our `sets_detail` mirrors this; export can emit this shape later. |
| Liftosaur supersets doc | AGPL (docs only) | Supersets = shared group name; app moves to the next exercise after every set; "Supersets with: <next>" caption; colored group line; superset-specific rest timer; sets never locked (tap anything to jump). Mirrors our play queue + outline. |
| react-body-highlighter (giavinh79, MIT) / Plexapro fork | MIT | Front/back muscle map with highlighted muscles; our dataset's muscle names map to its muscle ids. Candidate for the exercise "info" sheet (Phase 3/4); verify license and size before adding. |
| workout-cool (snouzy) | MIT | Next.js fitness app with exercise database and plan builder; reference for exercise detail layout. |
| yuhonas/free-exercise-db (already used) | Unlicense | exercise names, muscles, instructions, still images |

## Addendum C (owner request): manage workouts
Every workout the owner creates or imports can be edited and deleted from the UI, with no hidden screens:
- Workouts list: each card has a visible "⋯" button (44px) with **Edit**, **Duplicate**, **Delete**; the workout preview screen header has the same menu. Edit opens the builder; Delete asks "Delete <name>? Past sessions keep their history." (confirm sheet, not window.confirm), then removes it and clears it from the weekly plan/overrides (plan day becomes a rest day with a notice). Undo toast for 6 seconds (soft delete via `deleted_at`, hard purge later) if cheap; otherwise a clear confirm.
- Deleting never changes completed sessions or the streak (sessions snapshot their exercises).
- Builder is reachable from "New workout" (Workouts header) and "Edit"; the existing delete button inside the builder stays.

### Addendum C, owner's chosen gestures (supersedes the "⋯ menu" wording above as the primary interaction)
- **Long-press** a workout card (500 ms, light haptic via `navigator.vibrate` where available, subtle scale-down) opens that workout in **edit mode**: the builder with every section/exercise/set editable. Changes are held as a draft; a sticky **Apply** button (bottom action bar) saves them to that same workout (atomic replace); **Cancel/✕** with unsaved changes asks "Discard changes?". Applying updates the workout everywhere it is scheduled.
- **Swipe left** on a card reveals a red **Delete** button (iOS-style, snaps open at ~80px, swipe back or tap elsewhere to close; vertical scroll must not trigger it). Tapping Delete opens a confirm dialog: "Delete this workout? <name> will be removed. Past sessions keep their history." with **Delete** (red) and **Cancel**. No delete without the dialog.
- Accessibility fallback: each card keeps a visible "⋯" button (Edit, Duplicate, Delete) so VoiceOver/keyboard users and anyone who does not discover the gestures can reach the same actions; plus a one-time hint under the list header: "Press and hold to edit · Swipe left to delete".
- Tests: gesture state machine unit-tested (long-press timer cancelled by movement > 8px or scroll; swipe threshold; horizontal vs vertical lock), RTL + Playwright touch emulation for long-press-to-edit-and-apply and swipe-to-delete-with-confirm.


## Phase 1b addendum: Today week navigation

The week strip shows one Sun–Sat week and swipes horizontally (CSS scroll-snap, three panels re-centred after settling) between weeks; chevrons and a range label ("Dec 20 – 26") sit above it, with a "Today" chip when the visible week is not the current one. Tapping a day selects it (dark filled initial); the title becomes the date and the To Do card shows that date's planned / done / missed state. Plan/Unplan this day (existing override API) is an explicit button for today and future dates. Weeks older than the recent-sessions window read done-days from `/api/sessions/calendar?month=`.
