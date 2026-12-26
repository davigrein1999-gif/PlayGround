# PlayGround

<!-- omgithub:readme:start -->
## 🚀 Build, play, and remix with OMGithub

**Created using [OMGithub.com](https://go.ondev.store/).**

[![OMGithub](https://img.shields.io/badge/OMGithub-Open%20project-orange?style=for-the-badge)](https://go.ondev.store/davigrein1999-gif/PlayGround)
[![GitHub](https://img.shields.io/badge/GitHub-Source-181717?logo=github&style=for-the-badge)](https://github.com/davigrein1999-gif/PlayGround)

- 🎮 [Open the project](https://go.ondev.store/davigrein1999-gif/PlayGround).
- ✨ [Remix this project](https://go.ondev.store/davigrein1999-gif/PlayGround?remix=1).
- 💻 [Explore the source](https://github.com/davigrein1999-gif/PlayGround).
- 🛠️ [Check build runs](https://github.com/davigrein1999-gif/PlayGround/actions).
- 🐛 [Report an issue](https://github.com/davigrein1999-gif/PlayGround/issues).
- 👤 [Explore the creator's projects](https://go.ondev.store/davigrein1999-gif).
- 🌍 [Create with OMGithub](https://go.ondev.store/).
<!-- omgithub:readme:end -->

---

# GTA VI: Afterglow — Android 15 build

**GTA VI: Afterglow** is an original, fan-made open-world sandbox set in a neon
Vice City-style city. The entire game — city, vehicles, peds, combat, wanted
system, five story jobs, phone, radio, pickups and finale — is rendered
procedurally on a 2D canvas with synthesized WebAudio, so there are no external
art or audio assets.

The web build at the repository root is the single source of truth. The
`android/` project wraps it in a full-screen, edge-to-edge **Android 15 (API 35)**
WebView app that targets `sdk 35` / `minSdk 26`.

## Ready-to-install APK

```
dist/afterglow-android15-1.0.0.apk
```

- Package: `com.afterglow.vicecity` — label **Afterglow**, version `1.0.0`
- Signed (APK Signature Scheme v2) with the project demo key
  `android/keystore/afterglow-release.jks` (password `afterglow2026`, alias
  `afterglow`). This is a self-signed demo key for sideloading — generate your own
  keystore before publishing anywhere.
- Install on a device or emulator with USB debugging enabled:

```bash
adb install -r dist/afterglow-android15-1.0.0.apk
adb shell am start -n com.afterglow.vicecity/.MainActivity
```

## Android 15 specifics

- **Edge-to-edge (mandatory on targetSdk 35):** `MainActivity` draws behind the
  status/navigation bars and display cutout, hides the system bars, and pushes
  the real `systemBars | displayCutout` insets into CSS variables
  (`--safe-t/-b/-l/-r`, in dp) so the HUD, minimap and touch controls stay clear
  of punch-holes and gesture bars on every rotation.
- **Assets via `WebViewAssetLoader`:** the web build is served from
  `https://appassets.androidplatform.net/assets/www/` rather than `file://`, which
  gives ES modules a real origin and keeps `localStorage` saves persistent across
  launches.
- **Fullscreen landscape:** locked to `sensorLandscape`, keeps the screen on, and
  removes scrollbars, overscroll, long-press selection and zoom.
- **Back button:** Android 15's `OnBackInvokedDispatcher` (and `onBackPressed` for
  older releases) closes the phone, finale or pause sheet first; from live
  gameplay it opens the pause menu; from the title it backgrounds the app.
- **Lifecycle:** `onPause` auto-pauses and saves the game so a call or the home
  button never costs progress; `onResume` restores the WebView timers.
- **Native haptics:** `window.AndroidApp.vibrate(ms)` via `@JavascriptInterface`
  adds short vibration feedback on damage, mission completion and wasted/busted.
- **Low-FX mode on software GL:** `detectSoftwareRenderer()` switches the UI and
  canvas to a lighter profile, and the title poster is deferred so the start
  button stays responsive on software rasterizers / emulators.

## Build from source

Requirements: JDK 17+ (21 recommended), Android SDK with platform 35, and
Gradle 9.9.4 (or use the included `./android/gradlew` wrapper).

```bash
# The build copies index.html, css/ and js/ from the repo root into the APK assets.
JAVA_HOME=/path/to/jdk-21 ANDROID_HOME=/path/to/android-sdk \
  ./android/gradlew -p android assembleRelease assembleDebug
```

Outputs:

- `android/app/build/outputs/apk/release/app-release.apk`
- `android/app/build/outputs/apk/debug/app-debug.apk` (WebView remote debugging enabled)

## Verification

Verified in a real **Android 15 (API 35, x86_64) emulator** with the signed
release APK and with adb/CDP-driven touch input:

- cold launch → title screen → **START GAME** → gameplay
- touch joystick movement, aim/fire stick, CAR / USE / RELOAD / RADIO / PHONE buttons
- entering a car and the mission **Courier Van**, driving/steering, radio cycling
- phone → **Sunset Run** mission start → stage 1 "Deliver the van to the Vice Docks"
- hardware **Back** opens pause, closes the phone, and resumes; onPause saves
- save survives `force-stop` + cold relaunch and **START GAME** resumes it
- Wasted → **RESPAWN** via touch, and the finale overlay fits and closes on a phone viewport

Screenshots from the Android 15 emulator are in `screenshots/android15-*.png`.
The desktop/mobile browser captures are `screenshots/final-desktop.png` and
`screenshots/final-mobile.png`.

## Play in a browser

```bash
./start.sh          # or any static file server rooted at the repo root
```
