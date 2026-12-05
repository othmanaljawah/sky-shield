# 5. Release Readiness Plan

Status today: **ready for a closed playtest, not for a public release.** Tasks are grouped by who can do them. Claude can't do tasks that need physical devices, accounts, money, signatures or real players.

## 5.1 Before the closed playtest

| # | Task | Owner | Input / output | Done when |
| --- | --- | --- | --- | --- |
| R1 | Install the latest debug APK (`builds/sky-shield-0.29.0-debug.apk`) on the cheapest and one mid-range Android phone | Owner / test team | Fill in the PERF_BUDGETS real-device table | Stage 5 played at Low / Medium / High in both layouts; 20+ minutes in a row; sound and vibration checked |
| R2 | Safe saves and native storage (P0-1, P0-2): **done in 0.27.0** | Claude | Code, tests, an APK | Old-version and corrupt-save tests pass; a reinstall-free update keeps progress on the emulator |
| R3 | Playtest build: analytics for new features, export checked | Claude | Test build | Export file opens with `npm run summarize` |
| R4 | Recruit 30 players (age mix as the target audience; parental consent for children) | Owner | Player list, consent forms | Signed consent on file |
| R5 | Run the playtest per [TEST_GUIDE.md](../TEST_GUIDE.md) | Owner / test team | Export files, interview notes | 30 exports collected |
| R6 | Summarise results | Claude (from the real files only) | `npm run summarize` report + recommendations | Report written; **no invented numbers** |

## 5.2 Before a public release

| # | Task | Owner | Notes |
| --- | --- | --- | --- |
| R7 | Final app id (replaces `com.example.skyshield`), then update `capacitor.config.ts`, `build.gradle`, `project.pbxproj`, `codemagic.yaml` | Owner decides, Claude applies | Can't change after the first store upload |
| R8 | Name trademark search | Legal advisor | "Sky Shield" not yet searched |
| R9 | Apple Developer account, App Store Connect API key, first Codemagic run | Owner | Never commit the `.p8` key ([CLOUD_BUILD_SETUP.md](../CLOUD_BUILD_SETUP.md)) |
| R10 | Real iPhone test (mid-range) | Owner / test team | Acceptance criterion 7 |
| R11 | Release keystore for Android (signed AAB) | Owner | Keep two safe copies |
| R12 | Native Arabic review of all text, and the digit choice per market | Native speaker | KNOWN_ISSUES #6, #7 |
| R13 | Store listings: icon, screenshots, short and long descriptions in Arabic and English | Owner + artist; Claude can draft text | Placeholder icon today |
| R14 | Data safety (Google) and privacy nutrition labels (Apple); Families / Kids category rules if children are targeted | Owner + legal | The game makes no network calls today; the analytics are local only |
| R15 | Permissions review (INTERNET, VIBRATE) | Claude + legal | INTERNET could be removed if no network use is planned |
| R16 | Monetisation decision | Owner | See 02, 2.5. Purchases need receipt verification (04, 4.6) |
| R17 | Final art and sound behind the existing interfaces | Artist, sound engineer | Code-made art and synthesised sound today |
| R18 | Release test pass: fresh install, update from the previous version, low storage, airplane mode, rotation, interruptions (calls, app switch) | Test team + Claude (emulator) | Real devices for the final sign-off |
| R19 | Merge pull request #1 into `main`, then smaller PRs per milestone | Owner approves | Claude merges only when asked |

## 5.3 Release gates

1. All P0 items are done.
2. R1 and R10 show the target frame rate on the cheapest supported phone (or Low quality is the default there).
3. The playtest shows that stages 1–3 are completed without outside help by most players (acceptance criterion 1).
4. Saves survive an app update and a force-stop (tested on a real device).
5. The legal, store and privacy items R7, R8 and R14 are complete.
