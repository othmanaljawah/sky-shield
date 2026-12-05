# Security Audit Report: Sky Shield 0.24.0

**Date:** 2026-11-13
**Scope:** this repository on branch `feature/3d-view`. That covers the web build, the Android and iOS Capacitor shells, the Codemagic CI configuration and the git history.
**Method:** source and configuration review, dependency audit, secret scan of all history, and a production build run in a browser.
**Not tested:** real devices, the live Codemagic account, and any hosting. These are listed under "Manual actions".

---

## 1. Executive summary

Sky Shield is a **fully offline, client-only game**. It has no server, no user accounts, no database, no API, no login and no payments. It sends nothing over the network: the only network request is the game loading its own content files from its own bundle.

Most of the requested checklist is therefore **not applicable** (authentication, password hashing, sessions, CSRF, CORS, rate limiting, SQL injection, uploads, admin panel). Those items are recorded as "N/A — no such component" in section 4, not as passed tests.

**What was found.** No Critical or High issues. There are 2 Medium issues, both hardening rather than exploitable flaws, plus 4 Low and 5 Informational.

**What was fixed.** Both Medium issues and 2 Low issues, all verified (tests, build, browser).

**Residual risk.** Low. It sits mainly in distribution:
- The playtest APK is a debug build.
- The App Store Connect key must be handled outside the repository.
- If the web build is ever hosted, the host must send the security headers.

This report does not claim the app is "completely secure". It records what was checked, how, and what is left.

## 2. Architecture and technology stack

| Part | Technology | Security-relevant notes |
| --- | --- | --- |
| Game | TypeScript, Phaser 3.90 (2D/canvas), three.js 0.187 (3D), Vite 8 | Static files only; content JSON is loaded from the game's own folder |
| UI | Own DOM helper `h()` in `src/ui/UiRoot.ts` | Text is always inserted as text nodes. There is no `innerHTML`, `eval` or `document.write` anywhere in `src/` |
| Storage | `localStorage` (`bdp.*` keys): save game, settings, play-data events | On the device only. Holds no personal data: the player id is a random anonymous `p-xxxxxxxx` |
| Play-data export | `FileExportService`: browser download, or the system share sheet on device | Only ever started by the tester tapping Export. Nothing is uploaded |
| Mobile | Capacitor 8 (Android WebView, iOS WKWebView). Plugins: Filesystem, Share, Haptics | No remote URL is loaded (`server.url` is not set) and mixed content is off |
| CI | Codemagic (`codemagic.yaml`): Android debug APK, iOS TestFlight | Signing goes through Codemagic's App Store Connect integration, so no secrets are in the repo |
| Source control | Private GitHub repository `sky-shield` | Commit author e-mail is visible to anyone with access |

**Entry points and trust boundaries**

| Entry point | Who can reach it | Notes |
| --- | --- | --- |
| Touch, mouse and keyboard input | The player | Game input |
| `localStorage` | Anyone with the device or a browser profile; adb on debug builds | |
| Query parameters `?stage=` / `?debug` | Only builds made with test hooks (`import.meta.env.DEV` or `VITE_TEST_HOOKS=1`) | Normal builds don't contain them. Verified: no `__stage` or `window.phaser` in `dist/` |
| Android launcher activity | Any app on the device | Exported, as every launcher is. It has no deep links and takes no intent data |
| FileProvider | Only files the app explicitly shares | Not exported |

## 3. Overall assessment

| Area | Before | After |
| --- | --- | --- |
| Injection / XSS | No sinks found | Same, plus a strict CSP as a second layer |
| Secrets | None in the code or the history | Same, plus `.gitignore` rules for keys, certificates and env files |
| Mobile config | FileProvider could share from all of external storage | Limited to the app's cache folder |
| Robustness | A damaged play-data store could stop the game from starting | Validated on load |
| Dependencies | 0 runtime advisories; 4 moderate in a dev-only icon tool | Unchanged (accepted; see V-08) |

## 4. Vulnerability inventory

| ID | Vulnerability | Severity | Affected component | Root cause | Fix applied | Verification | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| V-01 | No Content-Security-Policy. Any future XSS bug or injected script would run unrestricted | Medium | `index.html`, `vite.config.ts` | Not configured | A build-only Vite plugin adds a CSP `<meta>`: `script-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, and more | `dist/index.html` contains the policy. The production build was run in a browser (menu, stage select, a running stage with 3D, audio and HUD): 0 `securitypolicyviolation` events and 0 console errors | Fixed |
| V-02 | `.gitignore` did not exclude secret files (`.env*`, `*.p8`, `*.p12`, `*.jks`, `*.keystore`, `*.pem`, `*.mobileprovision`, Firebase configs). The `.p8` App Store Connect key is about to be created | Medium | `.gitignore` | Template default | Added ignore rules, keeping `.env.example` allowed | `git check-ignore` confirms `x.p8` is ignored and `.env.example` is not | Fixed |
| V-03 | The Android FileProvider exposed the whole external storage root (`external-path path="."`) | Low | `android/app/src/main/res/xml/file_paths.xml` | Capacitor template default | Removed `external-path`. Only `cache-path` is left, which is where the export file is written | Config review: export writes to `Directory.Cache`. **The share on a device is not yet tested** | Fixed (device check pending) |
| V-04 | A damaged or edited `bdp.analytics` entry (for example `{}` or `42`) made `events.push` throw at start-up, so the game would not start | Low | `src/services/LocalAnalyticsService.ts` | `JSON.parse` result not type-checked | Accept only an array, and only well-formed events | New test in `tests/milestone7.test.ts` covers 5 bad inputs and keeps the valid events | Fixed |
| V-05 | The `INTERNET` permission is declared but the game never uses the network | Low | `AndroidManifest.xml` | Capacitor template default | Not changed. Removing it would make "no network" enforceable, but it must first be tested on a device | — | Open (recommendation) |
| V-06 | `android:allowBackup="true"`: saves and play data go to Android backup and `adb backup` | Low | `AndroidManifest.xml` | Template default | Not changed: restoring a save on a new phone is wanted, and the data holds nothing personal | — | Accepted |
| V-07 | The dev server listens on the local network (`server.host: true`). Anyone on the same Wi-Fi can load the source while it runs | Informational | `vite.config.ts` | Intentional, for phone testing (README) | Not changed. Run it only on trusted networks | — | Accepted |
| V-08 | `uuid` < 11.1.1 (GHSA-w5hq-g745-h8pq, moderate), pulled in through `@capacitor/assets` → `@trapezedev/project` → `xcode` | Informational | Dev dependency (icon generator) | Upstream | Not changed. It is only used at build time on the developer's machine, the vulnerable code path (`buf` argument) is not reachable, and the offered fix downgrades `@capacitor/assets` (breaking) | `npm audit --omit=dev`: 0 vulnerabilities | Accepted |
| V-09 | The playtest APK is a **debug** build: debuggable, debug-signed, WebView debugging on, no minification | Informational | `codemagic.yaml`, `build.gradle` | A debug build is what the playtest needs | Not changed. Before any public release, build a signed release and keep the keystore outside git | — | Open (manual) |
| V-10 | `config.xml` has `<access origin="*"/>` | Informational | `android/app/src/main/res/xml/config.xml` | Cordova leftover in the Capacitor template; Capacitor doesn't use it for navigation | Not changed | — | Accepted |
| V-11 | Commit author e-mail is in the git history | Informational | Git history | Git metadata | The repository is private | `gh repo view`: PRIVATE | Accepted |

**N/A — the component does not exist in this project.** These checks were not run, and nothing passed or failed:
- authentication, passwords, MFA, sessions and cookies
- RBAC, admin routes and IDOR
- password reset and recovery
- database, SQL/NoSQL injection and backups
- server APIs, CORS, rate limiting and DDoS
- file uploads
- SSRF, open redirect, request smuggling and server-side deserialization
- server logs and monitoring

**If a backend is ever added**, for example online leaderboards or accounts, all of these must be reviewed before it ships.

## 5. Security testing results (only tests actually run)

| Test | Tool or method | Result |
| --- | --- | --- |
| Dependency audit | `npm audit`, `npm audit --omit=dev` | 4 moderate, all in one dev-only chain (V-08); runtime: 0 |
| Secret scan, full history | `git log --all -p` searched for private keys, AWS/GitHub/Google/Slack/OpenAI-style tokens, `storePassword`/`keyPassword`, `api_key = "…"` | 0 matches |
| Secret files in history | `git log --all --name-only` searched for `.p8`, `.p12`, `.jks`, `.keystore`, `.env`, `secret`, `key` | 0 matches |
| DOM injection sinks | grep for `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval(`, `new Function` in `src/` | 0 matches; the `h()` helper appends children as text |
| Network use | grep for `fetch`, XHR, WebSocket, `sendBeacon`, URLs in `src/` | One `fetch` of the game's own content (relative `BASE_URL`) |
| Test hooks in the production build | grep of `dist/` for `__stage`, `window.phaser` | 0 matches |
| Source maps in the production build | `dist/assets/*.map` | None |
| CSP effect | Production build served by `vite preview`, played in a browser; listener for `securitypolicyviolation` | 0 violations, 0 console errors |
| Regression | `tsc --noEmit`, `vitest run` (186 tests) | All pass |

**Not run**, so no claims are made about these:
- OWASP ZAP, Burp Suite: there is no server to scan.
- Semgrep: not installed. The equivalent pattern checks above were done by hand.
- TLS and header tests: there is no hosting.

## 6. Remaining risks

1. **Distribution builds (V-09).** A debug APK can be inspected by anyone who installs it with adb access. This is acceptable for a closed playtest, not for a store.
2. **The App Store Connect `.p8` key.** It is handled outside the repo (Codemagic integration). It now also cannot be committed by accident (V-02).
3. **Local data can be edited by the device owner** (saves, coins, play data). This is inherent to an offline game. Treat exported play data as untrusted input. `npm run summarize` already ignores foreign and duplicate files.
4. **A future web hosting needs headers.** The CSP `<meta>` cannot set `frame-ancestors`, HSTS or the other headers (section 8).
5. **Device behaviour not yet re-tested after V-03.** That is the play-data share on Android.

## 7. Manual actions required from you

1. On a phone, export play data once (Settings → Export) to confirm the share sheet still works after V-03.
2. Keep the `.p8` key only in Codemagic and a password manager. If it was ever saved inside the project folder, delete that copy (it is now ignored, never committed).
3. Before a public release:
   - make a signed release build (V-09);
   - consider removing `INTERNET` after a device test (V-05);
   - write a privacy policy and the store data-safety answers ("no data collected or shared").
4. If the web build is hosted, configure the headers in section 8.

## 8. Recommended production configuration (web hosting only)

```
Strict-Transport-Security: max-age=31536000; includeSubDomains
Content-Security-Policy: <same as the meta tag>; frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
```

Also on the host: serve over HTTPS only, turn off directory listing, and serve only `dist/`. Never serve the repository root, `.git` or `node_modules`.

## 9. Prioritised action plan

1. Device check of the play-data export (V-03): before the playtest.
2. Signed release pipeline (V-09) and removal of `INTERNET` (V-05): before any store release.
3. Hosting headers (section 8): only if a web version is published.
4. Re-run this audit if a backend, accounts, payments or online features are added.

Modified files are listed in `SECURITY_REMEDIATION_LOG.md`.
