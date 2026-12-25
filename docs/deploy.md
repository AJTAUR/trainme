# Putting TrainMe online (step by step)

> **Do this once** (all on the phone, in Safari)
>
> 1. **Supabase:** create or open your project, tap **Connect**, copy the
>    **Transaction pooler** address, and put your database password in it.
> 2. **Vercel:** import the `trainme` repository, add **one** environment variable,
>    `DATABASE_URL` (that address), and tap **Deploy**.
> 3. **TrainMe:** open `https://<your app>/setup`, type the same database password,
>    tap through the steps and create your login.
>
> That is all. There are no other secrets to make up and nothing to delete afterwards.

The sections below explain the same three steps in detail, then how to install the app
on the iPhone. No terminal is needed, and nothing here costs money on the free plans.

If a screen looks different from what is described here, the websites change their
layouts now and then. Look for the same words.

**Safe to know first:** nothing in this repository contains passwords or secret
keys. Type secrets only into the Supabase and Vercel dashboards and the setup page.
Never paste them into a chat, an issue or a file in the repository.

## 1. What you need

| Thing | Why | Cost |
| --- | --- | --- |
| GitHub account (you already have it) | Holds the code | Free |
| Supabase account (supabase.com) | The database where workouts are saved | Free plan |
| Vercel account (vercel.com, sign in with GitHub) | Runs the app on the internet | Free "Hobby" plan |
| Your iPhone (Safari) | To set up, install and use the app | n/a |
| Optional, later: Upstash account (upstash.com) and a computer for one command | The "Time's up" alert at the exact second, even when the phone is locked | Free plan |

Vercel publishes whatever is on the repository's `main` branch.

## 2. Supabase: get the database address

1. Go to supabase.com and sign in. Open your project, or tap **New project**, name it
   `trainme`, pick the region closest to you and wait until it is ready.
2. **The database password** is chosen when the project is created. If you do not know
   it, set a new one under **Project Settings, Database, Reset database password**.
   Use a **strong** one: tap Supabase's **Generate password** button, or make up 20 or more
   **letters and numbers only**. TrainMe refuses a weak one: it needs 16 or more characters
   (or at least 12 with a lowercase letter, an uppercase letter and a digit).
   Save it in your password manager; you type it again in section 4.
3. At the top of the project page, tap **Connect** and find the **Transaction pooler**
   address (type **URI**, not the Prisma / ORM tab). It looks like
   `postgresql://postgres.abcdefghijklmnop:[YOUR-PASSWORD]@aws-0-us-east-1.pooler.supabase.com:6543/postgres`.
   Check that the port is **6543** and the host ends in **pooler.supabase.com**. Do not use
   "Direct connection" (`db.<id>.supabase.co`): it may not work from Vercel.
4. Copy it into a private note and replace the `[YOUR-PASSWORD]` placeholder (it may read
   `[YOUR-DATABASE-PASSWORD]`), **including the brackets**, with your database password.

This full address is your `DATABASE_URL`. Treat it like a password.

If your password has special characters such as `@ : / ? # %`, each must be written in its
URL-encoded form inside the address (`@` is `%40`, `:` is `%3A`, `/` is `%2F`, `?` is `%3F`,
`#` is `%23`, `%` is `%25`). On the setup page you type the password normally. Resetting it
to letters and numbers is simpler.

## 3. Vercel: one variable, then Deploy

1. Go to vercel.com and sign in with GitHub.
2. Tap **Add New...**, then **Project**. Find the `trainme` repository and tap **Import**.
   (If it is not listed, tap "Adjust GitHub App Permissions" and allow that repository.)
   Leave the framework (Next.js) and Root Directory (`./`) as they are.
3. Open **Environment Variables** and add one row: name `DATABASE_URL`, value the address
   from section 2.
4. Tap **Deploy** and wait a couple of minutes.

If you change a variable later, Vercel uses it only after a new deployment: open
**Deployments**, tap the three dots on the newest one, then **Redeploy**.

## 4. TrainMe: the setup page

1. In Vercel, open **Settings**, then **Domains**. The short address there, for example
   `https://trainme.vercel.app`, is your **production domain**. In Safari open it with
   `/setup` at the end.
2. **Step 1:** type your **Supabase database password** and tap **Continue**. It is kept only
   on this page while it is open; it is never saved on the phone or put in an address.
3. **Step 2:** check that the database host shown is your Supabase one (it ends in
   `pooler.supabase.com`), then tap **Create tables**.
4. **Step 3:** tap **Load exercises** (about 870 exercises; a few seconds).
5. **Step 4:** type your email and a **new** password for TrainMe (at least 10 characters and at most 72 bytes,
   not the database password) twice, then tap **Create my login**.
6. You see "Setup complete". Tap **Open the app** and sign in.

If something fails or you close the page, open `/setup` again and type the password: it
continues where it stopped.

**Finish setup right after deploying.** Until a login exists, anyone who knows your database
password can finish the setup, which is why it must be strong. Once your login exists, setup
is permanently closed: TrainMe has exactly one login, and the server refuses to create
another one (error 409), even with the right password. The page can then only update the database.

## 5. Alternative with zero pasting (Vercel's Supabase integration)

Vercel can connect Supabase itself and add the database address for you.

> **Not verified:** the menu names and variable names below come from Vercel's integration
> and were not checked by the developer. If `/setup` says the database is not configured,
> add `DATABASE_URL` by hand instead (sections 2 and 3).

1. Import the repository and deploy it as in section 3, but without adding a variable.
2. In the Vercel project open **Storage**, choose **Supabase**, and connect or create a
   database for this project. The integration should add a variable named `POSTGRES_URL`,
   which TrainMe uses when `DATABASE_URL` is not set. It ignores the integration's other
   variables.
3. **Redeploy** (section 3), then continue with section 4.

The setup page still asks for the database password. If the integration created the database,
it also chose the password: look in Vercel under **Settings, Environment Variables** for
`POSTGRES_PASSWORD`, or take the part of `POSTGRES_URL` between the second `:` and the `@`.
If Vercel does not show the values, add a `SETUP_TOKEN` (section 6), redeploy and type that
instead. Do not reset the password in Supabase in this case: `POSTGRES_URL` could then hold
the old one.

## 6. Good to know: how one variable is enough

- **Staying signed in.** TrainMe signs its login cookie with a key worked out from the
  database user, password and host. If you change the database password, put the new one in
  `DATABASE_URL` and redeploy; you are then signed out once, so just log in again.
- **The setup page** accepts the database password, because only you should know it.
- **Supabase's "Data API".** Supabase can publish tables on a public web address. TrainMe does
  not use that: when the tables are created, "Row Level Security" is switched on with no rules
  and Supabase's public roles lose access, so nothing can be read that way. You may also turn
  the Data API off in Supabase; TrainMe works either way.

### All settings

Only `DATABASE_URL` is needed. Everything else is optional.

| Name | What it is for | Secret? | Needed |
| --- | --- | --- | --- |
| `DATABASE_URL` | Supabase Transaction pooler address with your password (section 2) | Yes | **Yes** |
| `POSTGRES_URL` | Same thing, added by Vercel's Supabase integration (section 5). Used only when `DATABASE_URL` is not set | Yes | Instead of `DATABASE_URL` |
| `OWNER_EMAIL` | Fills in your email on the setup page | No | Optional |
| `SESSION_SECRET` | Advanced: your own login-cookie key, 40+ random characters. With it, changing the database password does not sign you out. A value that is too short is refused, not ignored | Yes | Optional |
| `SETUP_TOKEN` | Advanced: 24+ random characters that also unlock `/setup`, for example if you do not know the database password. Remove it after setup | Yes | Optional |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | `npm run push:keys` (section 9) | No (public) | For alerts |
| `VAPID_PRIVATE_KEY` | `npm run push:keys` (section 9) | Yes | For alerts |
| `VAPID_SUBJECT` | `mailto:` plus your email (section 9) | No | For alerts |
| `QSTASH_TOKEN` | Upstash QStash page (section 9) | Yes | For alerts |
| `QSTASH_CURRENT_SIGNING_KEY` | Upstash QStash page (section 9) | Yes | For alerts |
| `QSTASH_NEXT_SIGNING_KEY` | Upstash QStash page (section 9) | Yes | For alerts |
| `APP_BASE_URL` | Your production domain, no slash at the end (section 9) | No | For alerts |

Do not add `TRAINME_DB_DRIVER` or `TRAINME_PGLITE_DIR` in Vercel; those are only for local
testing and the app refuses to use them there.

## 7. Check it in the browser

Open your production domain and sign in with the email and password from section 4. The first
time, Home asks you to choose your workout days. Open **Library** and confirm you see
exercises with pictures.

## 8. Put it on your iPhone

1. Open **Safari** (it must be Safari) and go to your **production domain** (the
   short address from Settings, Domains; not a deployment URL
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
5. If you set up alerts (section 9), go to **Settings** and tap **Turn on alerts** in the "Timed-set alerts" card.
   Allow notifications when iPhone asks. (This only works from the Home Screen
   icon, not from a normal Safari tab.) Tap the test button if one is shown.
6. Now go through `docs/device-checklist.md` on the phone and fill in the
   Result column. That list is how we find anything iPhone-specific that cannot
   be tested on a computer.

## 9. Optional: alerts when a timed set ends (needs a computer once)

Without this, everything works except the "Time's up" alert on the locked phone.

1. On a computer, in the project folder (run `npm install` once first), run:

   ```
   npm run push:keys
   ```

   It prints `NEXT_PUBLIC_VAPID_PUBLIC_KEY=...` (public, shared with the phone) and
   `VAPID_PRIVATE_KEY=...` (secret). Run it only once and keep both: with new keys, every
   phone must tap "Turn on alerts" again.
2. Choose `VAPID_SUBJECT`: the word `mailto:` followed by your email, for example
   `mailto:you@example.com`. It tells Apple's push service who to contact.
3. Go to upstash.com, sign in and open the **QStash** tab. Copy **QSTASH_TOKEN**,
   **QSTASH_CURRENT_SIGNING_KEY** and **QSTASH_NEXT_SIGNING_KEY**. All three are secret.
4. `APP_BASE_URL` is your **production domain** from Vercel, Settings, Domains, starting with
   `https://` and with **no slash at the end**. **Do not** use an address from a deployment's
   page (such as `https://trainme-abc123-yourname.vercel.app`): Vercel puts those behind a
   login by default, the alert timer gets "401 Unauthorized", and alerts silently never arrive.
5. Add all seven variables in Vercel (Settings, Environment Variables), then **Redeploy**.
6. On the phone, open TrainMe from the Home Screen icon and tap **Settings, Turn on alerts**.

## 10. Updating the app later

Each time new code is merged into `main`, Vercel builds and publishes it automatically within a
few minutes. To get the new version on the phone, close the app fully (swipe it away) and reopen it.

If the new version also changes the database, TrainMe shows "TrainMe needs a quick update" at the
bottom of the screen: tap **Update now**. No password is needed, because you are signed in. The same
button is under **Settings, App updates**, which otherwise says "Database up to date". The update only
applies what is new and keeps your workouts and history. Until you tap it, workout lists and the
schedule do not load, but a workout you already started can be finished and is saved as usual.

Two other ways do exactly the same: `/setup` with the database password, then **Update database**;
or, from a computer, `npm run db:migrate` (see "Alternative: from a computer").

## 11. Backups

Once a month open **Settings**, then **Your data**, then **Export my data**. It
downloads a file with your workouts and history (it does not contain your
password). Keep a copy somewhere safe, such as iCloud Drive. Supabase (or Neon) also keeps its
own short history, but your own export is the real safety net.

## 12. If something is wrong

- **"Too many attempts" at login:** after 5 wrong passwords in a row the login
  locks for 15 minutes. Wait, then try again.
- **I was logged out and I did not do anything:** changing the database password (or
  `SESSION_SECRET`, if you set one) signs you out once. Sign in again.
- **I forgot my password:** see "Forgot your password?" below (it works from your phone).
- **Pages show an error right after deploying:** the tables are probably missing.
  Open `/setup` (section 4). After an update of the app, tap **Update now** instead (section 10).
- **Library is empty:** `/setup`, "Load exercises" (section 4), or `import:exercises` from a computer.
- **`/setup` says the database is not configured:** `DATABASE_URL` is missing, still contains
  the `[YOUR-PASSWORD]` placeholder or its `[ ]` brackets, or its password is missing or too weak
  (16 or more characters, or at least 12 with a lowercase letter, an uppercase letter and a digit).
  Use letters and numbers only: a raw `#`, `/`, `?` or stray `%` breaks the address. Fix it in
  Vercel (section 3), then Redeploy. To change the password itself, reset it in Supabase first.
- **`/setup` says "Sign-in is not configured":** remove `SESSION_SECRET` in Vercel, or use a
  stronger database password (16+ letters and numbers), then Redeploy.
- **`/setup` says "Too many wrong passwords":** once a login exists, 5 wrong tries lock the setup
  page for 15 minutes. Signing in to the app is not affected. Wait, then try again.
- **The sign-in page says "TrainMe has a configuration or server problem":** your password is not
  the problem. Open `/setup` and type the database password; it shows what is wrong.
- **`/setup` says "That isn't right":** type the Supabase **database** password (not your
  Supabase account password), exactly as it is in `DATABASE_URL`; capital letters matter. If the
  address contains URL-encoded characters such as `%40`, type the real character (`@`). Each
  wrong try waits a moment on purpose.
- **`/setup` says it "Could not reach the database":** `DATABASE_URL` must be the
  Supabase **Transaction pooler** address (port `6543`, host ending in `pooler.supabase.com`).
  If the message mentions the password, reset it (Supabase, Project Settings, Database), put the
  new one in the address, save it in Vercel and redeploy.
- **`/setup` says "Setup is already complete":** a login exists already. That is the normal end state.
- **A script says "TRAINME_DB_DRIVER=pglite is set in this terminal":** you are in
  a terminal used for local development. Open a fresh terminal window and run the
  command again there.
- **The logs say "SESSION_SECRET must be a random string of at least 40 characters":** if you
  added `SESSION_SECRET`, it is too short or still the example text: remove it (it is optional)
  or use 40+ random characters. If you did not, `DATABASE_URL` is missing or its password is
  too weak (section 2). Then redeploy.
- **Alerts never arrive:** `APP_BASE_URL` must be the production domain from
  Settings, Domains (not a deployment URL with a random hash, which answers
  QStash with "401" because of Deployment Protection). Check it matches exactly with
  no trailing slash, all three QStash values are set, then redeploy. On the
  phone, Settings, Turn on alerts again. Also check iPhone Settings,
  Notifications, TrainMe is allowed, and that a Focus mode is not hiding it.
- **Sync chip says something is waiting:** it needs internet; it sends itself
  once you are back online. In Settings you can tap **Retry sync**.
- Vercel's **Deployments** page, then a deployment's **Logs**, shows server errors. Send a screenshot to whoever is helping.

## Change your password

On the phone: **Settings**, then **Account**, then **Change password**. Type your current
password, then the new one twice (at least 10 characters) and tap **Change password**. After 5
wrong current passwords the form locks for 15 minutes.

This phone stays signed in. **Other devices also stay signed in** until their login expires (up to
30 days after they signed in). To sign every device out now, change the database password: reset it
in Supabase, put the new one in `DATABASE_URL` in Vercel and redeploy (section 6). If you set
`SESSION_SECRET`, change that instead.

This is your TrainMe login. The database password is a different one and does not change here.

## Forgot your password?

You can do this from your phone, with no computer:

1. **Vercel:** open the project, **Settings, Environment Variables**, and add `SETUP_TOKEN` with
   any **24 or more random letters and numbers** (make it up, then keep it in your password
   manager). Skip this if your Supabase database password is strong (16 or more characters): you
   can type that instead.
2. **Redeploy** (Deployments, the latest one, Redeploy) and wait until it is Ready.
3. Open `https://<your app>/setup`, type the token (or the database password) and tap **Continue**.
4. On "Setup is already complete", find **Reset login password**. Type a new password twice (at
   least 10 characters, at most 72 bytes; emoji and accented letters count as more) and tap
   **Reset login password**. It says "Password reset. You can sign in with the new password now."
   Your workouts are kept.
5. **Close the door again:** in Vercel set `SETUP_TOKEN` back to the dummy value `disabled`
   (shorter than 24 characters, so it is ignored) and **Redeploy**.

Wrong tries wait a moment, and 5 wrong tries in a row lock `/setup` for 15 minutes. The reset
also clears the sign-in lock for your login. Other devices stay signed in until their login
expires (up to 30 days).

**Second option, from a computer:** follow "Alternative: from a computer" and run only
`npm run seed:user`, with the **same email** as your login. It replaces the password and keeps
your workouts. (With a different email it refuses: "An owner already exists".)

## Alternative: Neon instead of Supabase

TrainMe also works with a Neon database (any address ending in `.neon.tech` uses
Neon's own driver automatically). Instead of section 2:

1. Go to neon.tech and sign in. Click **Create project**. Name it `trainme`.
   Pick the region closest to you.
2. On the project page, click **Connect** (or "Connection details").
3. Make sure **Pooled connection** is switched on, and copy the connection
   string. It starts with `postgresql://` and ends with `?sslmode=require`.
4. Keep it somewhere private for now (a password manager is ideal). This is
   your `DATABASE_URL`. Treat it like a password.

Then continue with section 3. The setup page works the same with Neon: type the password from
your Neon address (the part between the second `:` and the `@`). It shows your Neon host in step 2.

## Alternative: from a computer

Instead of the setup page you can create the tables, your login and the exercise
library with terminal commands. `seed:user` is also how you set a new
password if you forgot yours. You need Node 22 LTS or newer and this repository on your computer;
run `npm install` once in the project folder.

These run once, from the project folder, on your own computer. They connect to
your database using the `DATABASE_URL` from section 2.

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
(section 10). Either way it stays on your computer only.
