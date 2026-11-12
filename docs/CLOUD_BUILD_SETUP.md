# GitHub and Codemagic setup (iOS without a Mac)

The repository is ready for its first cloud build (checked 2026-11-12, version 0.24.0). This page lists what was prepared and the steps that need your accounts. `codemagic.yaml` holds the two workflows; the README section "Cloud builds" has the short version.

## Already prepared

| Check | State |
| --- | --- |
| No secrets in the repository | Scanned every tracked file: no keys, keystores, certificates, `.env` or `local.properties`; no personal paths |
| Build outputs kept out | `node_modules/`, `dist/`, `builds/` (APKs) and native build folders are ignored; the repository is about 4 MB |
| Works on Linux and macOS, not only Windows | `android/gradlew` is marked executable in git; `.gitattributes` keeps shell scripts with LF line endings; the lockfile includes the macOS and Linux build-tool packages, so `npm ci` works there |
| iOS version | `MARKETING_VERSION` follows the app version (0.24.0); `npm run set-version -- x.y.z` now updates package, Android and iOS together |
| iOS build number | `VERSIONING_SYSTEM = apple-generic` is set, so the workflow's `agvtool` step can stamp Codemagic's build counter (TestFlight needs a new number per upload) |
| Export compliance | `ITSAppUsesNonExemptEncryption = false` in Info.plist (the app uses no encryption), so TestFlight builds don't stop at Apple's encryption question |
| Orientation, plugins | Portrait and landscape allowed; the Haptics plugin is in the Swift package list |

## Steps that need you

### 1. Choose the final app id (do this first)

`com.example.skyshield` is a placeholder. The id **cannot be changed after the first store upload**, and it is also the bundle id Apple registers. Pick one you control, for example `com.<your-company>.skyshield`, then change it in:

- `capacitor.config.ts` (`appId`)
- `android/app/build.gradle` (`applicationId`, and `namespace` if you want them to match)
- `ios/App/App.xcodeproj/project.pbxproj` (`PRODUCT_BUNDLE_IDENTIFIER`, two places)
- `codemagic.yaml` (`bundle_identifier`)

Then run `npx cap sync`. A trademark search for the name "Sky Shield" is still open (KNOWN_ISSUES #4).

### 2. Put the code on GitHub (private)

Use a **private** repository. Every commit records the author's e-mail address, and on a public repository anyone can read it. Codemagic works with private repositories.

From the project folder (the GitHub CLI is installed and signed in on this computer):

```bash
gh repo create sky-shield --private --source . --remote origin
git push -u origin feature/3d-view
```

Then decide which branch Codemagic builds. Either build `feature/3d-view` directly, or merge it into `main` first (all work since milestone 3 is on `feature/3d-view`; `main` is 18 commits behind).

### 3. Apple Developer account and App Store Connect

1. Join the Apple Developer Program (paid yearly, under the organisation that will publish the game).
2. In App Store Connect: **My Apps → +** → create the app with the bundle id from step 1, name, primary language and SKU.
3. **Users and Access → Integrations → App Store Connect API**: create a key with the *App Manager* role. Download the `.p8` file **once** and keep it safe; note the Issuer ID and Key ID. Never commit the `.p8` to the repository.

### 4. Codemagic

1. Sign in at codemagic.io with GitHub and add the `sky-shield` repository (allow access to the private repo).
2. **Team settings → Integrations → Developer Portal**: add the App Store Connect key (Issuer ID, Key ID, `.p8`) and name it exactly `skyshield_asc`.
3. Open the app in Codemagic. It reads `codemagic.yaml`. Start **iOS → TestFlight** by hand.
   - Signing certificates and profiles are created and fetched automatically through the key.
   - The build runs the unit tests first; a failing test stops it.
4. When it finishes, the build appears in App Store Connect → TestFlight after Apple's processing (usually 10–30 minutes). Add internal testers (up to 100, no review needed) and they install through the TestFlight app.
5. Optional: **Android → test APK** builds the same debug APK in the cloud.

### 5. If the first build fails

| Message | Likely cause |
| --- | --- |
| No matching profiles / bundle id not found | The bundle id in `codemagic.yaml` differs from App Store Connect, or the app was not created there yet |
| Integration `skyshield_asc` not found | The key name in Codemagic differs from `codemagic.yaml` |
| `agvtool` error | The Xcode project lost `VERSIONING_SYSTEM = apple-generic` (for example after recreating the iOS project) |
| Tests fail | The same `npm test` fails locally; fix it there first |

Send me the build log and I can fix anything on the project side.

## Before a public release (not needed for TestFlight)

- Real app icon and splash (KNOWN_ISSUES #5), privacy policy and the data-safety and App Privacy answers (the game collects nothing over the network; play data stays on the device until exported by the test team), a content review, and age rating answers suited to children.
- Android: a release keystore (kept out of git) and an increasing `versionCode`.
