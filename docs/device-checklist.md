# Real iPhone checklist (iOS 27.2.1, Home Screen web app)

Run this on the owner's iPhone after deploying (see `docs/deploy.md`). Everything
here is something a computer test cannot prove. Install first (Share, Add to Home
Screen), then run every check **from the Home Screen icon** unless it says Safari.
Leave the Result column empty until the check is done; write Pass, Fail, or
notes (and the date).

Tip: do the long ones (screen lock, notifications) on a normal workout day so
they double as real use.

| # | Check | How to test | Expected | Result |
| --- | --- | --- | --- | --- |
| 1 | Install and standalone look | Safari, open the site, Share, Add to Home Screen. Open from the new icon. | Icon shows the TrainMe image and name. App opens full screen, no Safari address bar, status bar readable. | |
| 2 | Login persistence | Sign in. Swipe the app away, wait 1 minute, reopen. Repeat the next day. | Still signed in (session lasts 30 days). | |
| 3 | Library images load | In Safari, open one exercise image URL (Library, open an exercise, long-press its picture, Open Image, or copy the address; it is a `raw.githubusercontent.com/yuhonas/free-exercise-db/<sha>/...` link with the pinned commit). Then open Library in the app. | Image opens in Safari. Library cards show two-photo crossfade, no broken-image icons. | |
| 4 | No auto-lock for 5 minutes (wake lock) | Settings, Display and Brightness, Auto-Lock set to 30 seconds (temporary). Start a workout from the Workout tab. Do not touch the phone for 5 minutes. | Screen stays on the whole time. Repeat once with Low Power Mode **on** (Control Centre or Settings, Battery). Note whether it still stays on; if it does not, see Known limits. Set Auto-Lock back afterwards. | |
| 5 | Muted-video fallback | If check 4 failed on only one of the two Low Power Mode states, note which. | Screen stays on in the failing state because of the hidden muted video fallback, or the failure is written down here. | |
| 6 | Lock and unlock mid-workout | Start a workout, log one set. Press the side button to lock. Wait 2 minutes, unlock, open the app. | Workout clock shows about 2 minutes more than before (not reset, not frozen). The logged set is still there. | |
| 7 | Timed-set countdown across a lock | Start a timed set (e.g. 60 s). After 10 s lock the phone for 20 s, then unlock. | Countdown shows about 30 s left (not 50 s, not restarted). | |
| 8 | Timed alert on lock screen | Settings, Turn on alerts (allow). Start a 30 s timed set, then lock the phone. | A "Time's up" notification appears on the lock screen at about 30 s with sound. | |
| 9 | No double alert with app open | Start a 20 s timed set and keep the app open and visible. | One in-app beep at 0. No lock-screen notification on top of it (or at most the app being visible suppresses it). Note exactly what happens. | |
| 10 | +15s / -15s then lock | Start a 60 s timed set. Tap +15s, then -15s -15s. Lock. | Alert arrives once, at the adjusted end time (not at the original one). | |
| 11 | Pause / resume then lock | Start a 60 s timed set, pause at 40 s left, wait 20 s, resume, then lock. | Alert arrives once, about 40 s after resume, not 20 s after the original start. | |
| 12 | Offline logging then reconnect | Start a workout. Turn on Airplane Mode. Log 3 sets, change a weight, finish. Turn Airplane Mode off and wait about 30 s. | While offline the sync chip shows sets are waiting. After reconnecting the chip shows everything is synced. History shows the session once, with exactly the sets logged, no duplicates. | |
| 13 | Kill the app mid-workout | Start a workout, log 2 sets. Swipe the app away in the app switcher. Reopen from the icon. | Workout resumes with the same clock continuing and the 2 sets still logged. | |
| 14 | Swap after sets are done | In a workout, finish 2 sets of an exercise, then swap it for another. Finish the workout. Open it in History. | History keeps both: the original ("X, 2 sets done") and the replacement with its sets. | |
| 15 | Units lb to kg | Make a template with a 20 lb exercise. Log a set at 20 lb and finish. Settings, Units, switch to kg. Read the warning, confirm. | Warning explains rounding before switching. Template now shows 10 kg. The earlier logged set in History still shows 20 lb. | |
| 16 | Streak: move today's workout | On Home, on a scheduled day tap Move today's workout and pick a later day. | Today no longer needs a workout; the later day is scheduled. Streak not broken. | |
| 17 | Streak: missed day | (Understand only, do not test deliberately.) A scheduled day that ends with no finished workout resets Current to 0. Rest days never matter. | You can explain this in your own words after reading Home. Optional: confirm after a real missed day. | |
| 18 | Streak: bonus workout | On a rest day tap Train anyway (bonus). Finish a workout. | Streak Current does not change; "Bonus workouts" goes up by 1. | |
| 19 | Export | Settings, Your data, Export my data. | A JSON file downloads (see it in Files or the share sheet). Open it: it has workouts and history and contains no password hash (search for "hash" and "password"). | |
| 20 | Timezone and late workouts | Settings shows your correct Time zone. Do a workout that starts at 9 pm local time. | In History and the Home calendar it counts for that same calendar day (not the next day). | |
| 21 | Credits | Settings, Credits. | Shows the free-exercise-db credit (public domain, Unlicense) and the pinned commit SHA that matches `exercise-db.lock.json`. | |
| 22 | Keypads and no zoom | In a workout tap a reps field, then a weight field. In a template tap the Weight field and Workout name. | Numeric keypad for reps; decimal keypad for weight. The page does not zoom in when a field is focused and does not stay zoomed after. | |
| 23 | Safe areas | Open Home, Workout (with the bottom Finish bar) and Templates. Rotate is not needed. | Bottom tab bar and Finish bar sit above the home indicator bar, not behind it. Top content clears the status bar and Dynamic Island. Every button is easy to tap with the thumb. | |
| 24 | Rest timer (bonus) | Settings, turn on automatic rest. Log a set. | Rest countdown appears just above the Finish bar (not overlapping it) and beeps at 0 when the app is open. | |
| 25 | Offline reopen (workout in progress) | Open the app once with signal (sign in, wait about 10 s). Start a workout, log a set. Turn on Airplane Mode. Force-quit the app (swipe it away), reopen from the icon. | It opens to Home or the workout from the saved copy; open Workout and the workout is still running with the set logged. Log another set and tap Finish. After Airplane Mode is off, History shows the workout once. Also with no workout running: Workout tab still lists your workouts ("saved on this phone earlier") and Start works. If a page was never saved you see a dark "Can't reach TrainMe..." page with Reload, "Back to your workout" and "Home", never Safari's error page; on that page tap "Back to your workout": it must open the workout. Seeing that page for Workout or Home is a Fail. Offline, History, Library and Settings showing that page is expected. | |
| 26 | Home shows "syncing" and refreshes after Finish | Airplane Mode on, finish a workout, go to Home. Turn Airplane Mode off and stay on Home. | While offline the Today card shows "Workout saved on this phone, syncing…". Within about 30 s of reconnecting the chip disappears and Today shows "Workout done" with the streak updated, without reloading. | |
| 27 | Light Mode readable | iPhone Settings, Display and Brightness, Appearance: **Light**. Open Library, type in the search field, tap a muscle chip. Open a workout's Swap and a template's Add exercise. Open Settings (selects). | Everything stays dark and readable: typed text, placeholder, chips (selected chip is white with dark text), cards, selects and the keyboard. Switch Appearance back afterwards. | |
| 28 | Push cancelled on Finish | Turn on alerts. Start a 60 s timed set, then within a few seconds tap Finish (or Discard) and confirm. Lock the phone and wait 90 s. | No "Time's up" notification arrives for that set. | |
| 29 | Swap changes tracking type | In a workout tap Swap on a timed exercise (e.g. Plank). Check "Track as" shows Timed; tap Weighted; pick a lift. | The new card shows reps and weight fields (10 reps, 0 weight) instead of a countdown. Do the same from a lift to Timed: the card shows a 30 s countdown. | |
| 30 | "Also change this exercise in my saved workout" | Swap an exercise with the checkbox **off**, finish; open the template: unchanged. Next workout, swap with the checkbox **on**. | With it off the saved workout is untouched. With it on, "Saved workout updated." appears and the template now has the new exercise in the same place, the other exercises unchanged. With no signal it shows an error but the swap in the workout still happens. | |
| 31 | Offline right after a fresh install (proves the sign-in warm-up) | Delete the TrainMe icon (and in Safari, Settings, Advanced, Website Data, remove the site, so nothing is saved). With signal: Safari, open the site, Add to Home Screen, open from the icon, sign in. **Do not open Workout.** Stay on Home with signal for about 10 seconds. Turn on Airplane Mode. Force-quit the app, reopen from the icon. Tap **Workout**, then **Start** on a workout. Log a set and tap **Finish**. Turn Airplane Mode off and wait about 30 s. | Home opens offline. Workout opens (no Safari "not connected" error, no "Can't reach TrainMe" page), Start works, the set logs and Finish works. After reconnecting the sync chip shows everything synced and History shows the workout once. | |
| 32 | /setup works with the database password only | In Vercel only `DATABASE_URL` is set (no `SETUP_TOKEN`, no `SESSION_SECRET`). Open `/setup`, type the Supabase database password, Continue, then run the steps. | The database host is shown, each step unlocks the next, and it ends with "Setup complete" and "this page is now closed", with no reminder to delete anything. | |
| 33 | /setup rejects a wrong password | Open `/setup`, type a wrong password, Continue. | "That isn't right. Use your Supabase database password." after a short pause; no database host or buttons are shown. | |
| 34 | /setup returns "already complete" after the owner exists | After setup, open `/setup` and type the right database password. | "Setup is already complete", no form to create another login. | |
| 35 | Login works without SESSION_SECRET | With no `SESSION_SECRET` in Vercel, open the production domain and sign in with the email and password from `/setup`. Close and reopen the app. | Home opens and you stay signed in. Library shows exercises with pictures. | |
| 36 | Database update from the phone | Only after an app update that changes the database: open `/setup`, type the database password. | "Update database" is shown; after tapping it the page says the database is up to date. Workouts are still there. | |
| 37 | Changing the database password signs you out once | Only when you change it anyway: reset it in Supabase, put the new one in `DATABASE_URL` in Vercel, redeploy, open the app with signal. | You are asked to log in again, once. Your usual TrainMe email and password still work and all workouts are there. | |
| 38 | Change password works | Settings, Account, Change password: type the current password and a new one twice, tap Change password. Try Show passwords first. Accept Keychain's update prompt. | "Password changed.", the fields are empty, and you are still signed in after closing and reopening the app. Keychain offers to update the saved password for your email. | |
| 39 | The old password stops working | After check 38: Log out, sign in with the old password, then with the new one (sign in with autofill the second time). | The old one gives "Invalid email or password"; the new one works. | |
| 40 | Wrong current password is rejected | In Change password type a wrong current password. | "Your current password is wrong." and nothing changes. (5 wrong tries lock the form for 15 minutes.) | |
| 41 | Another device stays signed in (known limitation) | Sign in on a second device or browser, then change the password on the phone. | The second device stays signed in until its login expires (up to 30 days). This is expected. | |
| 42 | Reset a forgotten password from the phone | In Vercel set `SETUP_TOKEN` to 24+ random letters and numbers and redeploy. Open `/setup`, type the token, Continue. Under "Reset login password" type a new password twice and tap the button. | "Password reset. You can sign in with the new password now." Log out, sign in with the new password (accept Keychain's prompt). The old password gives "Invalid email or password". Workouts are still there. | |
| 43 | Reset rejects a wrong token and a bad password | On `/setup` type a wrong token, then (with the right token) try a 9-character password, mismatching confirmations, and a very long one (over 72 bytes). | The wrong token shows "That isn't right" and no reset form. The bad passwords show plain messages and change nothing; your current password still signs in. | |
| 44 | Close setup again after a reset | In Vercel set `SETUP_TOKEN` to `disabled` and redeploy. Open `/setup` and type the old token. | "That isn't right" (or a database-password-only page); the token no longer opens the reset form. | |

## Known limits (not bugs)

- **No sound while the phone is locked** except through the push notification.
  The in-app beep only works while the app is open and was started by a tap.
- **Focus modes can silence alerts.** iOS may deliver the notification silently
  or hold it back when Do Not Disturb or another Focus is on. Allow TrainMe in
  your Focus settings if you want alerts to break through.
- **Low Power Mode** may stop the hidden muted video from autoplaying, and iOS
  may release the screen wake lock sooner. If the screen locks in Low Power
  Mode, turn that mode off for workouts.
- Alerts only work for the app installed on the Home Screen, not in a Safari tab.
- **The silent (ring/silent) switch mutes Web Audio.** With the switch on silent the
  in-app beeps (timed set, rest timer) make no sound; the lock-screen notification
  follows your notification settings instead.
- **Offline start needs one online visit first.** The offline copy of the app (Home
  and Workout) is saved a few seconds after the first sign-in with signal (and
  refreshed on each later visit); logging out deletes it;
  Library, History and Settings need a connection.
- Alert timing depends on Apple's push service; a delay of a few seconds is normal.
