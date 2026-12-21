# StreamVault

StreamVault is a media discovery, playback, and TV casting app powered by a lightweight web/API backend on **Vercel** and a **hybrid Android APK** with on-device direct streaming and native notifications.

Live web app: [https://stream-vault-app-six.vercel.app](https://stream-vault-app-six.vercel.app)

## Features

- **Browse & Watch:** Curated **Horizon** and **Sodium** catalogs alongside **Rust** live/upcoming matches and standings tables (Premier League, LaLiga, Serie A, Bundesliga, Ligue 1, UEFA Champions League, MLS, Brasileirão Série A, CONMEBOL Libertadores & Sudamericana, Saudi Pro League, and Saudi Super Cup).
- **Cinema Opening & Player:** Netflix-style opening intro (plays once per session, tap or press any key to skip), HLS audio track and quality switching, fullscreen theater mode, smooth buffering, and TV casting.
- **Hybrid Android Playback:** Includes a native `127.0.0.1` OkHttp relay inside the Android APK so streams can load directly from the device without burning server bandwidth. Web browsers keep server relay enabled by default to bypass CORS and header checks.
- **Native Notifications:** Android notification channels and scheduled kickoff reminders for favorite teams, plus friend message alerts.
- **GitHub Update Checker:** Checks the latest GitHub Release automatically after launch (toggleable via **Settings → Show updates**, with manual **Check for updates**). Shows **Later** and **Update now**, opening the direct APK download in the system browser inside the Android app.
- **Custom Branding & Themes:** Multiple dark/light themes, optional banner artwork, and gold-on-obsidian StreamVault TV launcher icons and dark splash screens generated from `public/icon.svg`.
- **Accounts, Friends & History:** Optional Firebase-backed sign-in, avatars, friend chat, and watch history.

## Run Locally

Requires Node.js 22.12 or newer.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

For a production build:

```bash
npm run build
npm start
```

Copy `.env.example` to `.env` for local development. Don't commit private API keys or secrets.

## Deploy on Vercel

The repository includes `vercel.json` and the serverless adapter in `api/index.ts`.

1. Push your repo to GitHub.
2. Import the repository on [vercel.com](https://vercel.com) (Hobby free tier works with no credit card).
3. Click **Deploy** — Vercel serves the built frontend from `dist/` and routes `/api/*` through `api/index.ts`.
4. If using Firebase sign-in, add your `.vercel.app` domain under **Firebase Console → Authentication → Settings → Authorized domains**.

Note on Vercel Hobby limits: Fast Origin Transfer is capped at **10 GB/month** (and Fast Data Transfer at **100 GB/month**). Using Direct mode inside the Android APK keeps video off Vercel's proxy so Vercel handles only lightweight JSON API traffic.

## Build the Android APK

The committed `android/` project is built automatically in GitHub Actions (Java 21, Gradle 8.14.3, Android SDK 36).

- Defaults to `https://stream-vault-app-six.vercel.app` (overridable via the `CAPACITOR_SERVER_URL` repository variable under **Settings → Secrets and variables → Actions → Variables**).
- Every push to `main` touching web/Android files (or a manual run via **Actions → Build StreamVault Android APK**) uploads `StreamVault-Android-APK` (`app-debug.apk`) as a build artifact.
- Make sure the repository is **Public** if you want unlimited free GitHub Actions build minutes.

### Publish an In-App Update Release

Pushing a version tag builds the APK and automatically attaches `StreamVault-v<version>.apk` to a GitHub Release so installed apps detect the update:

1. Bump `version` in `package.json` and `versionName` / `versionCode` in `android/app/build.gradle`.
2. Commit and push to `main`.
3. Tag and push the release:

```bash
git tag v1.0.1
git push origin v1.0.1
```

### Regenerate App Icons & Splash Screens

To update the Android launcher icons, round icons, adaptive foregrounds, and dark splash screens from `public/icon.svg`:

```bash
node scripts/generate-android-icons.mjs
npx cap sync android
```

## Notes

- Only use links and media you have permission to access.
- Third-party catalog and stream hosts may change layout or block datacenter IPs from time to time.
- StreamVault doesn't guarantee that every external link will play.
