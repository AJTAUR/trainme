# Putting TrainMe online (step by step)

This guide takes you from "code on GitHub" to "app on your iPhone's Home Screen".
**Everything can be done from the phone** (Safari): you click through Supabase
(the database) and Vercel (runs the app), then open a one-time setup page in the
app. No terminal is needed. Nothing here costs money on the free plans.

(Alert sounds when a timed set ends also need Upstash and a key pair made once on a
computer; that part is optional and can wait, see 4c and 4d. Computer users can still
use the terminal scripts instead of the setup page, see "Alternative: from a computer".
Prefer Neon to Supabase? See "Alternative: Neon instead of Supabase".)

Take your time. If a screen looks different from what is described here, the
websites change their layouts now and then. Look for the same words.

**Safe to know first:** nothing in this repository contains passwords or secret
keys. You will type secrets only into the Supabase and Vercel dashboards and the
setup page. Never paste them into a chat, an issue or a file in the repository.

## 1. What you need

| Thing | Why | Cost |
| --- | --- | --- |
| GitHub account (you already have it) | Holds the code | Free |
| Vercel account (vercel.com, sign in with GitHub) | Runs the app on the internet | Free "Hobby" plan |
| Supabase account (supabase.com) | The database where workouts are saved | Free plan |
| Your iPhone (Safari) | To set up, install and use the app | n/a |
| Optional, later: Upstash account (upstash.com) and a computer for one command | The "Time's up" alert at the exact second, even when the phone is locked | Free plan |

## 2. Decide about the code branch (your decision)

Vercel deploys from the repository's default branch, which is `main`. The
finished app currently lives on the branch `claude/quirky-franklin-k0zo69`.
**Merging that branch into `main` is your decision.** When you are happy, open
the pull request on GitHub and merge it. (Or, to try it first without merging,
you can tell Vercel to deploy the work branch as a "preview"; the steps below
then apply to that preview, but a preview URL is not a good permanent home
screen app, so merge before the final install.)

## 3. Create the database (Supabase)

1. Go to supabase.com and sign in (GitHub works). Click **New project**. Name it
   `trainme`. For **Database Password** choose a long password made of **letters
   and numbers only** (special characters work too, but then they must be
   "URL-encoded" in the next step, which is easy to get wrong). Save it in your
   password manager. Pick the region closest to you. Click **Create new project**
   and wait a minute until it is ready.
2. At the top of the project page, tap **Connect**.
3. Find the **Transaction pooler** connection string (under "Connection String",
   type URI; it may be listed as "Transaction pooler" with "Shared Pooler").
   Use the plain **URI** tab, not the Prisma / ORM variant: nothing should follow
   `/postgres` at the end (no `?pgbouncer=true`; the app removes such extras anyway).
   It looks like
   `postgresql://postgres.abcdefghijklmnop:[YOUR-PASSWORD]@aws-0-us-east-1.pooler.supabase.com:6543/postgres`
   (the placeholder may read `[YOUR-PASSWORD]` or `[YOUR-DATABASE-PASSWORD]`).
   Check two things: the port is **6543** and the host ends in **pooler.supabase.com**.
   (Do not use "Direct connection" (`db.<id>.supabase.co`): serverless functions on
   Vercel need the pooler, and the direct address may not work from Vercel at all.)
4. Copy it into a private note and replace the `[YOUR-…PASSWORD]` placeholder,
   including the brackets, with your database password. If your password has special characters
   such as `@ : / ? # %`, replace each with its URL-encoded form (`@` is `%40`,
   `:` is `%3A`, `/` is `%2F`, `?` is `%3F`, `#` is `%23`, `%` is `%25`), or simpler:
   reset the password to letters and numbers under **Project Settings, Database,
   Reset database password**.
5. This full address is your `DATABASE_URL`. Treat it like a password.

**About Supabase's "Data API":** Supabase can publish database tables on a public web
address for apps that talk to the database directly. TrainMe does not use that. When
the tables are created (step 8), every table gets "Row Level Security" switched on with
no rules, and Supabase's public roles lose access, so nothing can be read through the
Data API. If you like, you can also turn the Data API off in Supabase (Project
Settings, Data API / API, "Enable Data API" off). TrainMe works either way.

## 4. Make the secret values

Write each into a private note as you go.

### 4a. SESSION_SECRET (keeps you logged in)

Any random string of **at least 40 characters**. On the iPhone the easiest way is the
Passwords app (or your password manager): create a new entry, let it suggest a
strong password, and combine two suggestions to get 40+ characters. On a computer,
`openssl rand -base64 48` prints a good one. The app refuses to start with anything
shorter than 40 characters or with the placeholder text from `.env.example`. If you
ever change it, you will simply be logged out everywhere and need to sign in again.

### 4b. SETUP_TOKEN (unlocks the one-time setup page)

Another random string, **at least 24 characters** (make it the same way as 4a, a
different value). It lets you, and only you, run the setup page in step 8. You
delete it again after setup.

### 4c. Push alert keys (VAPID) (optional, can wait; needs a computer once)

In the project folder run:

```
npm run push:keys
```

It prints two lines:

- `NEXT_PUBLIC_VAPID_PUBLIC_KEY=...` the **public** key. It is shared with the
  phone so the phone can sign up for alerts. It is not secret. (Its name starts
  with `NEXT_PUBLIC_` because the website needs to read it.)
- `VAPID_PRIVATE_KEY=...` the **private** key. This one is secret. Only the
  server may know it.

Run the command only once and keep both. If you generate new keys later, every
phone must tap "Turn on alerts" again.

Also choose `VAPID_SUBJECT`: the word `mailto:` followed by your email, for
example `mailto:you@example.com`. It tells Apple's push service who to contact
if something goes wrong. It is not secret.

### 4d. Upstash QStash (the timer that fires the alert) (optional, with 4c)

1. Go to upstash.com, sign in, open the **QStash** tab (console.upstash.com/qstash).
2. On that page you will see **QSTASH_TOKEN**, **QSTASH_CURRENT_SIGNING_KEY**
   and **QSTASH_NEXT_SIGNING_KEY**. Copy all three. All three are secret.

## 5. Create the Vercel project

1. Go to vercel.com and sign in with GitHub.
2. Click **Add New...** then **Project**. Find the `trainme` repository and click **Import**.
   (If it is not listed, click "Adjust GitHub App Permissions" and allow that repository.)
3. Check the settings it shows:
   - **Framework Preset:** Next.js (it detects this on its own).
   - **Root Directory:** leave as `./` (the repository root).
   - **Production Branch:** `main` (Settings, then Git, if you need to check later).
4. Open **Environment Variables** and add the rows of the table in section 6
   (at least `DATABASE_URL`, `SESSION_SECRET`, `SETUP_TOKEN` and `OWNER_EMAIL`).
   For `APP_BASE_URL` put a temporary placeholder such as `https://example.com`
   for now; you will correct it in step 9.
5. Click **Deploy**. The first build takes a couple of minutes. The app shows but
   nothing works yet because the database is still empty. That is expected.

## 6. All settings (environment variables)

| Name | Where to get it | Secret? | Needed |
| --- | --- | --- | --- |
| `DATABASE_URL` | Supabase Transaction pooler address with your password (section 3) | Yes | Yes |
| `SESSION_SECRET` | 40+ random characters (section 4a) | Yes | Yes |
| `SETUP_TOKEN` | 24+ random characters (section 4b). **Delete after setup.** | Yes | For setup only |
| `OWNER_EMAIL` | Your login email, `ajinkyadhopaokar@gmail.com` (the setup page fills it in for you) | No | Recommended |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | `npm run push:keys` (4c) | No (public) | For alerts |
| `VAPID_PRIVATE_KEY` | `npm run push:keys` (4c) | Yes | For alerts |
| `VAPID_SUBJECT` | `mailto:` plus your email (4c) | No | For alerts |
| `QSTASH_TOKEN` | Upstash QStash page (4d) | Yes | For alerts |
| `QSTASH_CURRENT_SIGNING_KEY` | Upstash QStash page (4d) | Yes | For alerts |
| `QSTASH_NEXT_SIGNING_KEY` | Upstash QStash page (4d) | Yes | For alerts |
| `APP_BASE_URL` | Your **production domain** from Vercel, Settings, Domains (for example `https://trainme.vercel.app`), no slash at the end (section 9) | No | Yes |

In Vercel, add each for **Production** (tick Preview too if you use previews).
Do not add `TRAINME_DB_DRIVER` or `TRAINME_PGLITE_DIR`; those are only for
local testing and the app refuses to use them on Vercel.

## 7. Redeploy after changing variables

Vercel only reads environment variables when it builds. After adding or changing
any of them: **Deployments**, the three dots on the newest one, **Redeploy**, and
wait for it to finish.

## 8. Run the one-time setup page (on the phone)

1. In Safari open `https://<your production domain>/setup` (for example
   `https://trainme.vercel.app/setup`; the production domain is in Vercel,
   Settings, Domains).
2. **Step 1:** type your `SETUP_TOKEN` and tap **Continue**. (The token is only kept
   on this page while it is open. It is never saved on the phone or put in an address.)
3. **Step 2:** the page shows the database host. Check it is your Supabase pooler host
   (it ends in `pooler.supabase.com`). Only the host is shown, never the password. Tap
   **Create tables**.
4. **Step 3:** tap **Load exercises** (about 870 exercises with pictures; it takes a
   few seconds). It shows how many were loaded.
5. **Step 4:** your email is filled in (from `OWNER_EMAIL`). Type a new password (at
   least 10 characters) twice and tap **Create my login**. The password is stored
   only as a scrambled hash.
6. You see "Setup complete". **Now delete the `SETUP_TOKEN` variable in Vercel**
   (Settings, Environment Variables, the three dots next to it, Remove) **and
   redeploy** (section 7). After that the setup page is switched off.

TrainMe supports exactly **one** login (yours); the database refuses a second one.

Each step unlocks after the previous one worked. If something fails or you close the
page, open `/setup` again and type the token: it continues where it stopped. Once a
login exists, the page only says "Setup is already complete" and cannot create
another login, even with the token.

## 9. Set APP_BASE_URL, then redeploy

1. In Vercel, open your project, then **Settings**, then **Domains**. Copy the
   address listed there: your **production domain**, for example
   `https://trainme.vercel.app` (a short name without a random part).
   **Do not** copy an address from a deployment's page (such as
   `https://trainme-abc123-yourname.vercel.app`, with a random hash in it): those
   belong to one single deployment, and by default Vercel puts them behind
   Deployment Protection (a Vercel login). The alert timer (QStash) cannot log in,
   gets "401 Unauthorized", and alerts silently never arrive.
2. Go to **Settings**, then **Environment Variables**, and set `APP_BASE_URL` to
   that production domain. It must start with `https://` and have **no slash at
   the end**, and must match exactly. (The alert timer proves its messages are
   genuine by checking this address, so a typo means alerts silently fail.)
3. Go to **Deployments**, click the three dots on the newest one, choose
   **Redeploy**. Wait for it to finish.

## 10. Check it in the browser

Open your production domain (the address from Settings, Domains). You should see the login screen. Sign in with your email and
the password from step 8. The first time, Home asks you to choose your workout
days. Open **Library** and confirm you see exercises with pictures.

## 11. Put it on your iPhone

1. Open **Safari** (it must be Safari) and go to your **production domain** (the
   same address as `APP_BASE_URL`, from Settings, Domains; not a deployment URL
   with a random hash, which would change with every deploy).
2. Sign in.
3. Tap the **Share** button (square with an arrow), scroll down, tap
   **Add to Home Screen**, then **Add**.
4. Close Safari. Open TrainMe **from the new Home Screen icon**. It should open
   full screen without Safari's address bar. Sign in again if asked.
   **Do this first sign-in with signal and keep the app open for about 10
   seconds afterwards.** That is when the app saves its offline copy of Home
   and Workout on the phone (the Home Screen app keeps its own copy, separate
   from Safari). After that it opens and runs a workout with no signal. Logging
   out (Settings, Log out) deletes that copy; the next sign-in with signal
   saves it again.
5. Go to **Settings** and tap **Turn on alerts** in the "Timed-set alerts" card.
   Allow notifications when iPhone asks. (This only works from the Home Screen
   icon, not from a normal Safari tab.) Tap the test button if one is shown.
6. Now go through `docs/device-checklist.md` on the phone and fill in the
   Result column. That list is how we find anything iPhone-specific that cannot
   be tested on a computer.

## 12. Updating the app later

Each time new code is merged into `main`, Vercel builds and publishes it
automatically within a few minutes. If a change adds database tables, the app needs
its migrations applied: add `SETUP_TOKEN` again in Vercel, redeploy, open `/setup`,
type the token and tap **Create tables** (it is safe to run again; it only applies
what is new), then delete `SETUP_TOKEN` and redeploy. (From a computer, `npm run
db:migrate` does the same, see "Alternative: from a computer".) To get the new
version on the phone, close the app fully (swipe it away) and reopen it.

## 13. Backups

Once a month open **Settings**, then **Your data**, then **Export my data**. It
downloads a file with your workouts and history (it does not contain your
password). Keep a copy somewhere safe, such as iCloud Drive. Supabase (or Neon) also keeps its
own short history, but your own export is the real safety net.

## 14. If something is wrong

- **"Too many attempts" at login:** after 5 wrong passwords in a row the login
  locks for 15 minutes. Wait, then try again.
- **I was logged out and I did not do anything:** changing `SESSION_SECRET`
  logs everyone out. Sign in again.
- **I forgot my password:** `/setup` cannot change it (it only creates the first login).
  From a computer run `seed:user` (see "Alternative: from a computer") with a new one,
  using the same email (the app has exactly one login; a different email is refused with
  "An owner already exists").
- **Pages show an error right after deploying:** the tables are probably missing.
  Run step 8 (`/setup`, "Create tables"), or `db:migrate` from a computer.
- **Library is empty:** `/setup`, "Load exercises" (step 8), or `import:exercises` from a computer.
- **`/setup` says "Setup is turned off":** `SETUP_TOKEN` is missing or shorter than 24
  characters. Add it in Vercel (section 6), then Redeploy (Vercel only reads new
  variables on a new deployment).
- **`/setup` says the token is not right:** type the exact `SETUP_TOKEN` value (it is case
  sensitive). Each wrong try waits a moment on purpose.
- **`/setup` says it "Could not reach the database":** `DATABASE_URL` must be the
  Supabase **Transaction pooler** address (port `6543`, host ending in
  `pooler.supabase.com`), with your database password in place of the `[YOUR-…PASSWORD]` placeholder.
  If the message mentions the password, reset it (Supabase, Project Settings,
  Database), put the new one in the address, save it in Vercel and redeploy.
- **`/setup` says "Setup is already complete":** a login exists already. That is the
  normal end state. Delete `SETUP_TOKEN` in Vercel and redeploy.
- **A script says "TRAINME_DB_DRIVER=pglite is set in this terminal":** you are in
  a terminal used for local development. Open a fresh terminal window and run the
  command again there.
- **"SESSION_SECRET must be a random string of at least 40 characters":** the
  value in Vercel is missing, too short, or still the example text. Type a new
  random value of 40+ characters (section 4a), then redeploy.
- **Alerts never arrive:** `APP_BASE_URL` must be the production domain from
  Settings, Domains (not a deployment URL with a random hash, which answers
  QStash with "401" because of Deployment Protection). Check it matches exactly with
  no trailing slash, all three QStash values are set, then redeploy. On the
  phone, Settings, Turn on alerts again. Also check iPhone Settings,
  Notifications, TrainMe is allowed, and that a Focus mode is not hiding it.
- **Sync chip says something is waiting:** it needs internet; it sends itself
  once you are back online. In Settings you can tap **Retry sync**.
- Vercel's **Deployments** page, then a deployment's **Logs**, shows server errors. Send a screenshot to whoever is helping.

## Alternative: Neon instead of Supabase

TrainMe also works with a Neon database (any address ending in `.neon.tech` uses
Neon's own driver automatically). Instead of section 3:

1. Go to neon.tech and sign in. Click **Create project**. Name it `trainme`.
   Pick the region closest to you.
2. On the project page, click **Connect** (or "Connection details").
3. Make sure **Pooled connection** is switched on, and copy the connection
   string. It starts with `postgresql://` and ends with `?sslmode=require`.
4. Keep it somewhere private for now (a password manager is ideal). This is
   your `DATABASE_URL`. Treat it like a password.

Then continue with section 4. The setup page (step 8) works the same with Neon; it
shows your Neon host in step 2.

## Alternative: from a computer

Instead of the setup page you can create the tables, your login and the exercise
library with terminal commands. These are also how you change the password later
(`seed:user`). You need Node 22 LTS or newer and this repository on your computer;
run `npm install` once in the project folder.

These run once, from the project folder, on your own computer. They connect to
your database using the `DATABASE_URL` from section 3.

**Open a fresh terminal window first.** If this terminal was ever used for local
development (README, "Local development"), it may still have
`TRAINME_DB_DRIVER=pglite` set, which points the scripts at a throwaway database
on your computer instead of your real database. `TRAINME_DB_DRIVER` must not be set here. The
scripts refuse to run when it is (unless you add `--local` on purpose), and before
writing anything they print the database host they are about to change, for
example `Target: database host ep-cool-name-123456.us-east-2.aws.neon.tech`.
Check that it is your Supabase (or Neon) host. (Only the host is printed, never the password.)

**Put the connection string in `.env.local`.** In the project folder create a file
named `.env.local` with this one line (paste your database address, keep the quotes):

```
DATABASE_URL='paste-your-database-address-here'
```

`.env.local` is git-ignored, so it is never uploaded. `db:migrate`, `seed:user` and
`import:exercises` all read it (for `db:migrate` the npm script loads it, because
drizzle-kit does not read `.env.local` on its own). Avoid typing the string in front
of a command instead (`DATABASE_URL='...' npm run ...`): that works, but it leaves
the database password in your shell history.

**Create the tables:**

```
npm run db:migrate
```

**Create your login.** This command asks you to type a password. It must be run
in a real terminal window (it refuses to run inside scripts or pipes on purpose,
so a password can never be left in a file or in your shell history):

```
OWNER_EMAIL=ajinkyadhopaokar@gmail.com npm run seed:user
```

Type your new password (at least 10 characters) twice. Nothing is shown while
you type; that is normal. The password is stored only as a scrambled hash.
Run the same command again any time to change the password.

**Load the exercise library** (about 880 exercises, 873 with pictures; needs internet):

```
npm run import:exercises
```

When you are done you may delete `.env.local`, or keep it for later migrations
(section 12). Either way it stays on your computer only.
