# Developing FitCodex

Tauri 2 app: Rust + SQLite backend (`crates/core`, no Tauri dependency), InBody OCR
(`crates/ocr`), a thin Tauri shell with Android plugins (`src-tauri`), and a React + TypeScript +
D3 UI (`src`). See [PLAN.md](PLAN.md) for architecture decisions and milestones.

## Running

### Desktop (Linux/Windows)

```sh
pnpm install
pnpm tauri dev          # development build with hot reload
pnpm tauri build        # installable bundles in target/release/bundle/
```

On Linux this needs the WebKitGTK 4.1 development packages (see the
[Tauri prerequisites](https://tauri.app/start/prerequisites/)).

### Android

This machine has everything installed under `~/Android` (JDK 21, SDK, NDK 28.2, an emulator
called `fitledger`). Set the environment first:

```sh
export JAVA_HOME=~/Android/jdk ANDROID_HOME=~/Android/Sdk NDK_HOME=~/Android/Sdk/ndk/28.2.13676358
```

From a VS Code terminal (VS Code is a snap), the snap's GTK and XDG variables break the build and
the desktop app; use a normal terminal.

- **Emulator:** `~/Android/Sdk/emulator/emulator -avd fitledger &`, then `pnpm tauri android dev`.
  For a quick emulator build: `pnpm tauri android build --debug --apk --target x86_64`.
- **Your phone:** turn on Developer options (tap Build number 7 times) and USB debugging, plug it
  in, accept the prompt, check `~/Android/Sdk/platform-tools/adb devices`, then
  `pnpm tauri android dev` (or install the release APK below).
- **Installable APK:** `pnpm tauri android build --apk --target aarch64` gives a signed arm64
  `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`
  (about 17 MB; building every ABI makes it about 60 MB). Install it with `adb install -r <apk>`,
  or copy it to the phone and open it. Debug and release builds have different signatures, so
  switching between them means uninstalling first (back up your data from the app first).

Release signing uses `~/Android/liftbook-release.jks`; its passwords are in
`~/Android/liftbook-keystore.properties` (copied to `src-tauri/gen/android/keystore.properties`,
which git ignores). Keep both safe: app updates must be signed with the same key.

## Releasing

1. Bump the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`.
   Also bump `bundle.android.versionCode` in `tauri.conf.json`: Android only installs a higher
   code, and a pre-release version such as `1.0.0-beta` doesn't raise the code on its own.
2. Commit on `main`, then build the signed arm64 APK (above): Settings › About shows the commit it was
   built from, with `-dirty` if there were uncommitted changes. Tag `v<version>` and push both.
3. Create a GitHub pre-release for the tag with the APK attached as `fitledger-<version>.apk`.
   The APK is over GitHub's 100 MB file limit for git with all ABIs and doesn't belong in the repo
   anyway: always attach it to the release.

For Google Play, see [PLAY_STORE.md](PLAY_STORE.md).

## How some things work

**Android native plugins.** `src-tauri/gen/android/.../fitledger/` holds `RestTimerPlugin.kt`
(notifications, alarms, share sheet, saving to Photos/Downloads) and `HealthConnectPlugin.kt`.
Each is registered under its own Tauri plugin (`resttimer`, `healthconnect` in
`src-tauri/src/lib.rs`): Android keys native plugins by the Tauri plugin's name, so two under one
name silently replace each other.

**Rest timer.** `RestTimerPlugin.kt` shows an ongoing notification (rest countdown / workout
clock). During each rest `RestChimeService.kt` runs as a media-playback foreground service: it
buzzes at 3, 2 and 1 s left and plays a chime on the media stream (media volume, ducking music) at
0, with the screen off or in another app. It is started while the app is in front, because
Android mutes audio from a service started in the background; an exact alarm 3 s before the end
restarts it if it was killed. On Android 14+ alarms are exact only once the user allows it
(Settings › Weigh-in days or Workout reminders › Allow on-time reminders); otherwise reminders can be up
to an hour late, and the backup alarm only shows the notification.

**Reminders.** During a live workout `src/nudges.ts` works out two reminders and hands them to
`RestTimerPlugin.kt` (`nudges`), which sets exact alarms (`NudgeReceiver`): mark off the next set
at rest end + 2 × (20 s + 4 s a rep) + 90 s (3 min after the last tick once every set is done),
and finish the workout at the median of the last 10 of that template (`typical_duration_s`) plus
max(10 min, 20 %). Weigh-in and workout-day reminders are `DayReminder.kt`: a cycle of days (a week
from a Sunday, or the active schedule's cycle), each with its own time, title and text, re-armed by
the receiver and after a reboot; a day already done (weighed in, workout started) is skipped.

**Backups.** The app keeps a consistent database snapshot in `backup/` (refreshed within a minute
of any change) and Android's own Auto Backup copies it to the user's Google account, restoring it
when the app is installed on a new phone. No sign-in or server is involved. Restore requires the
same signing key, which is one more reason to keep the keystore safe. To test on an emulator:
`adb shell bmgr transport com.android.localtransport/.LocalTransport`,
`adb shell bmgr backupnow io.github.njk639.fitledger`, then uninstall and reinstall.

**Google Drive backup (optional, Android).** Off by default; the Data page turns it on. The
automatic backup is then also uploaded to a "FitCodex" folder in the user's Drive, on the same
schedule and with the same number kept (`DrivePlugin.kt`, registered as the `drive` plugin; older copies
are deleted after each upload, `DriveRetentionTest.kt`). It
asks only for the `drive.file` scope, so it sees just the files it created. Google matches the app
by package name and signing SHA-1 against an Android OAuth client in a Google Cloud project, so
only APKs signed with the release key can sign in; there is no client ID or secret in the code.
While that project's consent screen is in "Testing", only listed test users can turn it on.

Exports and backups on Android save to `Download/FitCodex` (or open the share sheet). A weekly
automatic backup (`fitledger-auto-<date>.fitledger`, newest 4 kept) goes to the same folder, or to
`auto-backups/` in the app data folder on desktop; it can be turned off on the Data page.

**InBody result sheets.** Measure → Data & metrics → Scans → **Read images** reads InBody 580 result
sheets saved as PNG/JPEG on the device (`crates/ocr`, using the
[Ocrs](https://github.com/robertknight/ocrs) engine). The models aren't bundled: the first read
downloads them (12 MB) into `ocr-models/` in the app data folder and checks their SHA-256
(`fitledger_ocr::ensure_models`). Each value is read from its known place on the sheet and the
totals are cross-checked; anything doubtful opens in the scan form for a quick check.

**Home scales** (`crates/core/src/scales/`, `src-tauri/src/scales.rs`, `src/components/ScaleTools.tsx`).
A scale profile (JSON, `data/scales/`; format in its README) says what a device reports: the labels
its app prints (screenshots are read with `fitledger_ocr::labels`), the Health Connect packages that
write its data, and how to talk to it over Bluetooth. Scans carry a `source` (the profile id); scans
of one weigh-in arriving twice (Bluetooth, then Health Connect) merge within 3 min
(`merge_body_comp_scan`), and analyses use one source (`analysis_scans`). Debug screenshot reading
with `cargo run --release -p fitledger-ocr --example labels -- img.png specs.json`.

Bluetooth: `ScaleBlePlugin.kt` (Tauri plugin `scaleble`) only scans, connects and moves bytes; the
UI calls `scale_ble_pump` a few times a second, which feeds notifications through the pure
`scales::qn::QnSession` state machine and writes its replies. Every frame is kept in a capture log
(Share capture log in the weigh-in window) that `scale_ble_replay` (Scale profiles) runs through a
profile on any platform. When a scale stalls, tune `user_key` (1000 is what the Arboleaf, Feelfit
and GE apps register users with; 8 was the old default) and `algorithm` in a custom profile before
changing code. The scale should be set up once in its own app with the user as first user (on many
models only that user gets the scale's body composition), and that app closed while weighing in.

Shared scales: the user number on the scale is per phone (setting `scale_slot.<profile>`), so each
person's stored weigh-ins stay apart. Weigh-ins the scale kept while disconnected, and Health
Connect weigh-ins more than max(3 kg, 4 %) from the median of the last 30 days
(`Db::weigh_in_doubt`), go to `pending_weigh_in` (`crates/core/src/pending.rs`) until the user says
"That's me" or "Not me"; a rejected one is remembered so re-syncs don't bring it back. Any
weigh-in saved for today (scale, Health Connect) also switches off that day's weigh-in reminder. The
quick ⚖ Weigh in button (Today, top of Measure; setting `quick_weigh_in`) opens the weigh-in window
on the chosen profile.

**Health Connect sync** (`autoSyncHealthConnect` in `WearablesCard.tsx`) runs when the app opens,
when it comes back to the front and every 30 minutes while open, skipping if it synced in the last
15 minutes; a sync that added anything fires `health-synced` on `window` so Today and the Recovery
tab reload. Nothing syncs while the app is closed (that would need Health Connect's background-read
permission and a worker).

**Cardio.** Runs, rides and rows are distance + time exercises (`crates/core/src/cardio.rs`,
`src/cardio.ts`). Cardio PRs: longest distance, longest time and fastest pace (sessions of at
least 400 m). Weekly minutes are compared against a goal (default 150).

**Body fat estimates** (`src/bodyfat.ts`): US Navy method (waist and neck, plus hips for women,
measured within two weeks) and relative fat mass (height and waist). At each estimate, weight at
the nearest weigh-in gives lean mass (weight × (1 − body fat)), fat mass and skeletal muscle (lean
× the muscle share of lean mass on your InBody scans, else 0.56).

**Percentiles and strength tiers** (`crates/core/src/norms.rs`, `src/components/Standing.tsx`).
The tables in `data/norms/` (about 45 KB) are built by `scripts/build_norms.py` from the original
sources, which aren't kept in git (the script's header says where to get them):

- `body_composition.json`: Kelly et al. 2009 NHANES DXA LMS curves (L, M, S at ages 20–85 every 5
  years, by sex; the study gives separate curves for the three groups it sampled) for % fat, fat
  mass/height², lean mass/height² and arm + leg lean/height². Percentile = Φ(((x/M)^L − 1)/(L·S)),
  averaged over the three curves; the app doesn't ask for or store ethnicity. The study's "lean mass" includes bone mineral (its Methods), so it is compared with fat-free mass (FFMI) directly.
- `body_size.json`: CDC 2015–2018 percentiles (5th–95th) by 10-year age band for weight, BMI, waist
  and mid-upper arm; linear between points.
- `strength.json`: `{percentiles, min_n, lifts: {lift: {age_from, bw_from, male, female}}}`.
  OpenPowerlifting (raw and drug-tested, no DQs, ages 18+; squat, bench, deadlift; age bands 18–39,
  40s, 50s, 60s, 70+) and OpenWeightlifting (adult categories, no ages in the data; snatch,
  clean & jerk). Each lifter's best per lift and age band, 10 kg bodyweight bins with at least 100
  lifters, blended between the two nearest bins. Tiers: Novice from half the median, Intermediate
  from the 10th percentile, Advanced from the median, Elite from the 90th.
- `crossfit.json`: the same format from the Kaggle CrossFit athletes dataset (CC BY 4.0), built
  with `cargo run -p fitledger-core --example build_crossfit -- athletes.csv data/norms/crossfit.json`
  (checks the file against `norms::CROSSFIT_CSV_SHA256`; `norms::crossfit_tables`: lb → kg,
  implausible values dropped). Percentiles only, no tiers.
- `conversions.json`: `scripts/build_conversions.py <cache dir>` fetches Strength Level's community
  standards for about 115 exercises and their anchor lift (bench, squat, deadlift, clean & jerk)
  and fits "exercise ≈ a + b × anchor" over the five levels, per sex. Only a and b are kept.
  Strength Level lists dumbbells per dumbbell; two-dumbbell exercises are doubled.
- Exercises map to reference lifts in `norms::links`: the same lift, a variation through
  "your lift ≈ a + b × reference lift" with the study it comes from, or else a rough fit from
  `conversions.json` (marked "rough estimate"). Per-hand dumbbell weights are doubled first (the
  studies use both dumbbells), except for one-dumbbell exercises (`ONE_DUMBBELL` in
  `src/components/Standing.tsx`).

Age comes from the birth year and the profile (sex, height, birth year) is set on Measure →
Data & metrics → Body.

## Demo data and screenshots

```sh
cargo run -p fitledger-core --example demo_data -- demo.fitledger [end date]
```

builds a restorable backup with two years of made-up workouts, weigh-ins, cardio, InBody scans,
measurements, calories, goals, phases, templates and a schedule (deterministic, nobody's real
data). Restore it in the app, or on the emulator copy it over the database while the app is
stopped: `adb push demo.fitledger /data/local/tmp/demo.db`, then
`adb shell "run-as io.github.njk639.fitledger sh -c 'cp /data/local/tmp/demo.db fitledger.db'"`.
The README screenshots in `docs/screenshots/` come from it, taken on the emulator.

The emulator's software renderers (`swiftshader_indirect`, `guest`) crashed here on chart-heavy
pages; `-gpu host -no-audio` was stable.

## Loading data without the UI

```sh
cargo run -p fitledger-core --example import_strong -- <path/to/fitledger.db> strong_workouts.csv strong_weight.csv
```

The app's database is `fitledger.db` in the platform app-data folder (Linux:
`~/.local/share/io.github.njk639.fitledger/`).

## Tests

```sh
cargo test -p fitledger-core            # core tests (some use your real Strong export, see below)
cargo test --release -p fitledger-ocr   # OCR tests (real sheets in ~/my_data/inbody, if present)
pnpm test                               # frontend unit tests
pnpm build                              # type-check and build the UI
pnpm format                             # format the frontend
python3 scripts/build_library.py        # rebuild data/library/exercises.json after editing curated.psv
```

Some tests (`crates/core/tests/real_data.rs`, `crates/ocr/tests/real_sheets.rs`, kept out of git
via `.git/info/exclude`) run against real exports. Put `strong_workouts_*.csv` and
`strong_weight_*.csv` in `~/my_data` (or set `FITLEDGER_TEST_DATA`); those tests are skipped
otherwise. Never commit personal exports.
