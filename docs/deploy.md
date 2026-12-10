# Putting TrainMe online (step by step)

This guide takes you from "code on GitHub" to "app on your iPhone's Home Screen".
You will click through three websites (Vercel, Neon, Upstash) and run a few
commands on your own computer. Nothing here costs money on the free plans.

Take your time. If a screen looks different from what is described here, the
websites change their layouts now and then. Look for the same words.

**Safe to know first:** nothing in this repository contains passwords or secret
keys. Files that hold secrets (`.env`, `.env.local`) are ignored by git and are
never uploaded to GitHub. You will type secrets only into the Vercel dashboard
and into your own terminal.

## 1. What you need

| Thing | Why | Cost |
| --- | --- | --- |
| GitHub account (you already have it) | Holds the code | Free |
| Vercel account (vercel.com, sign in with GitHub) | Runs the app on the internet | Free "Hobby" plan |
| Neon account (neon.tech) | The database where workouts are saved | Free plan |
| Upstash account (upstash.com) | Sends the "Time's up" alert at the exact second, even when the phone is locked | Free plan |
| Your iPhone (Safari) | To install and use the app | n/a |
| Your own computer with a terminal, Node 22 LTS or newer and this repository downloaded | To run a few one-time setup commands | n/a |

On your computer, in the project folder, run `npm install` once.

## 2. Decide about the code branch (your decision)

Vercel deploys from the repository's default branch, which is `main`. The
finished app currently lives on the branch `claude/quirky-franklin-k0zo69`.
**Merging that branch into `main` is your decision.** When you are happy, open
the pull request on GitHub and merge it. (Or, to try it first without merging,
you can tell Vercel to deploy the work branch as a "preview"; the steps below
then apply to that preview, but a preview URL is not a good permanent home
screen app, so merge before the final install.)

## 3. Create the database (Neon)

1. Go to neon.tech and sign in. Click **Create project**. Name it `trainme`.
   Pick the region closest to you.
2. On the project page, click **Connect** (or "Connection details").
3. Make sure **Pooled connection** is switched on, and copy the connection
   string. It starts with `postgresql://` and ends with `?sslmode=require`.
4. Keep it somewhere private for now (a password manager is ideal). This is
   your `DATABASE_URL`. Treat it like a password.

## 4. Make the secret values

You need three groups of values. Write each into a private note as you go.

### 4a. SESSION_SECRET (keeps you logged in)

In a terminal run:

```
openssl rand -base64 48
```

Copy the long line it prints (64 characters). That is your `SESSION_SECRET`.
The app refuses to start with anything shorter than 40 characters or with the
placeholder text from `.env.example`, so paste the real value. If you ever change
it, you will simply be logged out everywhere and need to sign in again.

### 4b. Push alert keys (VAPID)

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

### 4c. Upstash QStash (the timer that fires the alert)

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
4. Open **Environment Variables** and add each row of the table in section 6.
   For `APP_BASE_URL` put a temporary placeholder such as `https://example.com`
   for now; you will correct it in step 8.
5. Click **Deploy**. The first build takes a couple of minutes. It may show the
   app but nothing will work yet because the database is still empty. That is expected.

## 6. All settings (environment variables)

| Name | Where to get it | Secret? |
| --- | --- | --- |
| `DATABASE_URL` | Neon connection string (section 3) | Yes |
| `SESSION_SECRET` | `openssl rand -base64 48` (section 4a) | Yes |
| `OWNER_EMAIL` | Your login email, `ajinkyadhopaokar@gmail.com` | No |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | `npm run push:keys` (4b) | No (public) |
| `VAPID_PRIVATE_KEY` | `npm run push:keys` (4b) | Yes |
| `VAPID_SUBJECT` | `mailto:` plus your email (4b) | No |
| `QSTASH_TOKEN` | Upstash QStash page (4c) | Yes |
| `QSTASH_CURRENT_SIGNING_KEY` | Upstash QStash page (4c) | Yes |
| `QSTASH_NEXT_SIGNING_KEY` | Upstash QStash page (4c) | Yes |
| `APP_BASE_URL` | Your **production domain** from Vercel, Settings, Domains (for example `https://trainme.vercel.app`), no slash at the end (section 8) | No |

In Vercel, add each for **Production** (tick Preview too if you use previews).
Do not add `TRAINME_DB_DRIVER` or `TRAINME_PGLITE_DIR`; those are only for
local testing and the app refuses to use them on Vercel.

## 7. Set up the database tables and your login (on your own computer)

These run once, from the project folder, on your own computer. They connect to
Neon using the `DATABASE_URL` you copied.

**Open a fresh terminal window first.** If this terminal was ever used for local
development (README, "Local development"), it may still have
`TRAINME_DB_DRIVER=pglite` set, which points the scripts at a throwaway database
on your computer instead of Neon. `TRAINME_DB_DRIVER` must not be set here. The
scripts refuse to run when it is (unless you add `--local` on purpose), and before
writing anything they print the database host they are about to change, for
example `Target: database host ep-cool-name-123456.us-east-2.aws.neon.tech`.
Check that it is your Neon host. (Only the host is printed, never the password.)

**Put the connection string in `.env.local`.** In the project folder create a file
named `.env.local` with this one line (paste your Neon string, keep the quotes):

```
DATABASE_URL='paste-your-neon-string-here'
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
(section 11). Either way it stays on your computer only.

## 8. Set APP_BASE_URL, then redeploy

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

## 9. Check it on your computer's browser

Open your production domain (the address from Settings, Domains). You should see the login screen. Sign in with your email and
the password from step 7. The first time, Home asks you to choose your workout
days. Open **Library** and confirm you see exercises with pictures.

## 10. Put it on your iPhone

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

## 11. Updating the app later

Each time new code is merged into `main`, Vercel builds and publishes it
automatically within a few minutes. If a change adds database tables, run
`npm run db:migrate` (with `DATABASE_URL` in `.env.local`, in a fresh terminal,
see section 7) on your computer **before** or right
after merging (it is safe to run again; it only applies what is new). To get the
new version on the phone, close the app fully (swipe it away) and reopen it.

## 12. Backups

Once a month open **Settings**, then **Your data**, then **Export my data**. It
downloads a file with your workouts and history (it does not contain your
password). Keep a copy somewhere safe, such as iCloud Drive. Neon also keeps its
own short history, but your own export is the real safety net.

## 13. If something is wrong

- **"Too many attempts" at login:** after 5 wrong passwords in a row the login
  locks for 15 minutes. Wait, then try again.
- **I was logged out and I did not do anything:** changing `SESSION_SECRET`
  logs everyone out. Sign in again.
- **I forgot my password:** run the `seed:user` command from step 7 again with a new one.
- **Pages show an error right after deploying:** the tables are probably missing.
  Run `db:migrate` (step 7).
- **Library is empty:** run `import:exercises` (step 7).
- **A script says "TRAINME_DB_DRIVER=pglite is set in this terminal":** you are in
  a terminal used for local development. Open a fresh terminal window and run the
  command again there.
- **"SESSION_SECRET must be a random string of at least 40 characters":** the
  value in Vercel is missing, too short, or still the example text. Paste the
  output of `openssl rand -base64 48`, then redeploy.
- **Alerts never arrive:** `APP_BASE_URL` must be the production domain from
  Settings, Domains (not a deployment URL with a random hash, which answers
  QStash with "401" because of Deployment Protection). Check it matches exactly with
  no trailing slash, all three QStash values are set, then redeploy. On the
  phone, Settings, Turn on alerts again. Also check iPhone Settings,
  Notifications, TrainMe is allowed, and that a Focus mode is not hiding it.
- **Sync chip says something is waiting:** it needs internet; it sends itself
  once you are back online. In Settings you can tap **Retry sync**.
- Vercel's **Deployments** page, then a deployment's **Logs**, shows server errors. Send a screenshot to whoever is helping.
