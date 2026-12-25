# TrainMe

A small personal workout app for one person, built to be used on an iPhone as a
Home Screen web app. It is an original project and is **not affiliated with
Trainwell** (no Trainwell content or branding is used).

## Features

- Workout templates (weighted, bodyweight, timed) built from a searchable exercise library
- Run a workout: log sets, edit reps and weights, swap exercises, rest and timed-set timers
- Works offline: sets are saved on the phone first and synced when back online
- Streak tracking with a weekly schedule, moves and bonus workouts
- Alerts when a timed set ends, even with the phone locked (web push)
- History, calendar, kg/lb units, JSON export, single owner login

## Tech stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Drizzle ORM,
Postgres (Supabase via postgres-js, or Neon via its HTTP driver; chosen from the database address),
Upstash QStash + web-push, Vitest, Playwright.

## Local development (no database account needed)

A throwaway local database (PGlite, stored in a folder) replaces Supabase/Neon. This mode is for
development and tests only; the app refuses it on Vercel and in production.

```
npm install
export TRAINME_DB_DRIVER=pglite
export TRAINME_PGLITE_DIR=$PWD/.local-db      # any folder; created on first use
export SESSION_SECRET=$(openssl rand -base64 48)
export OWNER_EMAIL=dev@example.com
DEV_SEED_PASSWORD='a-throwaway-pass' npm run seed:dev-user   # creates the local login
npm run import:exercises -- --local                          # optional, needs internet
npm run dev                                                  # http://localhost:3000
```

Run `seed:dev-user` and `import:exercises` while the dev server is stopped (the database
folder is used by one process at a time). `seed:dev-user` refuses to run unless the PGlite
driver is selected. `npm run e2e` seeds its own temporary database.

**Warning:** these `export`s stay in this terminal. Never run the production setup
(`db:migrate`, `seed:user`, `import:exercises` for the real database, see `docs/deploy.md`,
"Alternative: from a computer")
from it: open a fresh terminal, where `TRAINME_DB_DRIVER` must not be set. `seed:user` and
`import:exercises` refuse to run while `TRAINME_DB_DRIVER=pglite` is set unless you pass
`--local` (as above), and they print the database they are about to write.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js dev server, production build, run the build |
| `npm test` | Unit tests (Vitest) |
| `npm run build:verify` | Build, then `check:traces`: fails if a server chunk a route needs would not be packaged by Vercel (`next start` cannot show this). Run it before merging changes to `next.config.ts` or dependencies |
| `npm run e2e` | Playwright smoke test on a mobile viewport against `next dev` + PGlite (not part of `npm test`; needs a Chromium, see `playwright.config.ts`) |
| `npm run lint` | ESLint |
| `npm run db:generate` / `db:migrate` | Create / apply database migrations (`db:migrate` needs `DATABASE_URL` or `POSTGRES_URL`, read from `.env.local`) |
| `npm run seed:user` | Set the owner password at an interactive prompt (production database) |
| `npm run seed:dev-user` | Local PGlite login from `DEV_SEED_PASSWORD` (dev only) |
| `npm run import:exercises` | Load the exercise library at the pinned commit (`-- --local` for the PGlite dev database) |
| `npm run push:keys` | Print a new VAPID key pair for push alerts |

Phone-only deploys need none of the database scripts: the one-time `/setup` page, unlocked with
the database password, creates the tables, loads the exercises and creates the owner login (see
`docs/deploy.md`). `db:migrate`, `seed:user` and `import:exercises` remain available for computer
users.

## Configuration

One environment variable is required: `DATABASE_URL`. If it is not set, `POSTGRES_URL` (the name
Vercel's Supabase integration uses) is read instead. Its password must have 16+ characters (or 12+
with lowercase, uppercase and a digit), unless both overrides below are set. Optional overrides:

- `SESSION_SECRET` (40+ characters) signs the session cookies. Unset: the key is derived from the
  database user, password and host, so changing the database password signs you out once. An
  invalid value is an error, never ignored. The local PGlite mode has no database address, so it
  needs this one.
- `SETUP_TOKEN` (24+ characters) also unlocks `/setup`, next to the database password.

See `.env.example` for the rest (push alerts, `OWNER_EMAIL`).

## Passwords

- **Change your password:** Settings, Account, Change password. Sessions are stateless signed
  cookies, so other devices stay signed in until their cookie expires (30 days).
- **Forgot your password?** From your phone: in Vercel set `SETUP_TOKEN` to any 24+ random letters
  and numbers (or rely on a strong 16+ character database password), redeploy, open `/setup`,
  enter the token (or database password) and use **Reset login password**; then set `SETUP_TOKEN`
  back to the dummy value `disabled` and redeploy. From a computer: `npm run seed:user` with
  `OWNER_EMAIL` set to the same email. See `docs/deploy.md`.
- New passwords: at least 10 characters and at most 72 bytes (bcrypt ignores the rest; emoji and
  accented letters count as more). Existing passwords keep working.

## Deploying and phone testing

- [docs/deploy.md](docs/deploy.md): one-variable Vercel and Supabase setup from a phone (Neon and Upstash also covered)
- [docs/device-checklist.md](docs/device-checklist.md): what to verify on a real iPhone
- Design: `docs/superpowers/specs/2026-12-09-trainme-design.md`

## Exercise data license

Exercise names, instructions and images come from
[free-exercise-db](https://github.com/yuhonas/free-exercise-db), released under the
Unlicense (public domain). The exact commit used is pinned in `exercise-db.lock.json`
and shown under Settings, Credits.
