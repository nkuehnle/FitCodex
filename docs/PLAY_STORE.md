# Google Play

What to enter in Google Play Console and Google Cloud, and how to update the listing.

## The listing

Everything on the store page lives in [`fastlane/metadata/android/en-US/`](../fastlane/metadata/android/en-US):

| File | Play Console field |
|---|---|
| `title.txt` | App name (30 characters) |
| `short_description.txt` | Short description (80) |
| `full_description.txt` | Full description (4000) |
| `changelogs/<versionCode>.txt` | Release notes (500) |
| `images/icon.png` | App icon |
| `images/featureGraphic.png` | Feature graphic |
| `images/phoneScreenshots/*.png` | Phone screenshots, in file-name order (2 to 8) |

To change a text, edit its file. To change a picture, replace the file. Screenshots must be
exactly 9:16; ordinary phone screenshots are taller, so crop them or use the script below. Then check it all against Play's limits:

```sh
python3 scripts/check_store_listing.py
```

`python3 scripts/store_screenshots.py` retakes every screenshot from an emulator with the demo data;
its `SHOTS` list says which page each one shows. Paste or upload the results under Grow users › Store
presence › Main store listing.

## Building for Play

```sh
export JAVA_HOME=~/Android/jdk ANDROID_HOME=~/Android/Sdk NDK_HOME=~/Android/Sdk/ndk/28.2.13676358
pnpm tauri android build --aab --target aarch64 x86_64
```

Output: `src-tauri/gen/android/app/build/outputs/bundle/universalRelease/app-universal-release.aab`.
Every upload needs a higher `bundle.android.versionCode` than the last.

## App signing

Google signs the Play version with its own key (Play Console didn't offer "Change key" when the app was
set up on 2026-12-31); the release key signs what we upload. So:

- The Play version and the GitHub APK can't update each other. To switch, save a backup in the app,
  uninstall, install the other one and restore.
- Google Drive sign-in needs an Android OAuth client for each fingerprint: the release key's SHA-1
  (`BD:FD:0C:53:66:77:D0:BF:96:32:84:54:E0:95:64:8C:AD:65:9A:1A`) for the GitHub APK, and each SHA-1 on
  Protected with Play > Play Store protection > Manage Play app signing for the Play version.

## Google Drive backup

The app asks only for `drive.file`, which Google lists as non-sensitive, so there's no security review.
In [Google Cloud](https://console.cloud.google.com/auth/overview), in the project that has the app's
Android OAuth client:

- **Clients:** package `io.github.njk639.fitledger`, one Android client for each SHA-1 above.
- **Data Access:** only `.../auth/drive.file`.
- **Branding:** home page `https://nkuehnle.github.io/FitCodex/`, privacy policy
  `https://nkuehnle.github.io/FitCodex/privacy.html`, terms `https://nkuehnle.github.io/FitCodex/terms.html`,
  authorized domain `nkuehnle.github.io`. The logo is optional: 120 x 120, and adding one means the app has
  to go through brand verification.
- **Audience:** user type External, then **Publish app**. While it's in Testing, only listed test users
  can connect, and their access runs out after 7 days.

Brand verification is separate and optional: until it's done, Google's consent screen shows the domain
rather than the app's name and logo.

## App content answers

**Privacy policy:** `https://nkuehnle.github.io/FitCodex/privacy.html` (source: [privacy.html](privacy.html),
also shown in the app). **Ads:** no. **App access:** all of it works without signing in.
**Category:** Health & Fitness. **Target audience:** 18 and over (or 13 and over). **News, government,
financial features:** no.

**Content rating:** category "All other app types"; no to every question.

**Data safety.** Google counts data as collected when it leaves the phone. The optional Drive backup does
that, although only to the user's own account, so declare it:

- Collects or shares required data types: yes. Encrypted in transit: yes. Users can ask for deletion: yes
  (the privacy policy says how they delete it themselves). Account creation: none.
- Data types: Health info, Fitness info, and Personal info › Other info (sex, birth year). For each:
  collected, not shared, not processed ephemerally, optional, purpose "App functionality".

**Health apps:** Activity and Fitness, Nutrition and Weight Management, Sleep Management. Not a medical
device.

**Health Connect permissions** (all read-only):

| Permission | Why |
|---|---|
| Weight | Adds weigh-ins from the user's scale app to the bodyweight chart and goal. |
| Body fat, lean body mass, bone mass, body water mass | Adds scale readings to the body-composition charts, to show how much of a weight change is fat or lean mass. |
| Basal metabolic rate | Shown with the scan it came from. |
| Exercise | Adds runs, rides and other cardio recorded on a watch to the training log. |
| Distance, active calories | Shown for those cardio sessions, and used for pace and records. |
| Heart rate | Average and highest heart rate during the user's workouts and timed cardio. |
| Sleep, resting heart rate, heart rate variability | Charted in the Recovery tab, and used to point out fatigue when several lifts drop together. |
| Steps | Daily activity in the Recovery tab. |
| Past data (history) | Lets charts include data from before the app was installed. |

**Foreground service, media playback:** "When the user ticks off a set, a rest countdown starts. The
service shows the time left and plays a chime when the rest ends, over the user's music and with the
screen off, so they can put the phone down between sets. If it were interrupted, the chime would not play
and the user would miss the start of their next set. It ends with the rest, or when the user taps Skip."
Use case: media playback. It needs a link to a video of the rest timer running with the app in the
background.
