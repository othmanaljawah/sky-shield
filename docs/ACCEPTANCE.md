# Acceptance Status (0.24.0)

This checks the prototype against `build-prompt.md`, section 11 (acceptance criteria) and the updated sections 3, 6A and 10 (scope), on 2026-11-12 (milestone 24 device pass).

**Status:**
- **Met:** done and checked.
- **Partly:** done, but a check that needs real devices or accounts is still open.
- **Playtest:** can only be decided with the 30 players.

## Acceptance criteria (section 11)

| # | Criterion | Status | How it was checked / what is left |
| --- | --- | --- | --- |
| 1 | A new player can finish the 5 tutorial stages without outside help | **Playtest** | Each stage teaches one idea with a hint panel. Adaptive help appears after 2 losses in a row, and an Easy assist setting exists. Scripted beginner-level players win all 5 stages in both layouts (unit tests). Real players: count who needed help (TEST_GUIDE). |
| 2 | Controls are direct and continuous; the player is never reduced to watching | **Met** (confirm in playtest) | Tap a threat to select it, read the fire-control panel and fire one or two interceptors (or tap it again), tap to switch launchers, drag launchers between pads to face the threats, Shield and Slow abilities with cooldowns, radar and edge-arrow warnings. The TEST_GUIDE asks observers to note any "just watching" moment. |
| 3 | 3 threats and 3 defences behave as described and feel different | **Met** (feel: playtest) | Fast Rocket, Drone Swarm, Heavy Shell (plus the Big Carrier boss). Short-range, Long-range and Energy Shield defences. A unit test checks that no single defence beats every threat. |
| 4 | Coins can be earned, spent and upgraded, with a local wallet event log | **Met** | Wallet is an append-only event log with verification. Wins, the city bonus, defence purchases and upgrades, and building purchases are all logged events (unit tests; checked on the emulator). |
| 5 | Progress is saved and restored after closing the app | **Met**, with a caveat | Stages, stars, coins, defences, buildings and settings survived force-stops on the emulator. Since 0.27.0 phones save to a private file with a backup copy, older formats are upgraded, and an unusable save is never silently replaced (KNOWN_ISSUES #29, #34). Real-phone check pending. |
| 6 | Arabic (right-to-left) and English display correctly; no hard-coded text | **Met** (native review pending) | A unit test checks that every key used in code exists in both languages with matching placeholders. Arabic and RTL were checked on the emulator in both layouts. A native-speaker review is still needed (#6). |
| 7 | Stable frame rate on a low-end Android device and a mid-range iPhone | **Partly** | Emulated budget phone, 0.24.0 with fire control and the audio system: boss stage 58 fps (landscape) and 59 fps (portrait) on Medium after a fresh emulator start, sound on; all 5 stages 41–59 fps. A GPU-model leak that slowed long sessions was found and fixed in this pass (docs/PERF_BUDGETS.md). Real low-end Android and iPhone are **not tested** (#1, #2). |
| 8 | Build installs and runs on Android and iOS | **Partly** | Android: the 0.24.0 APK installed and all 5 stages played on the emulator in both layouts, English and Arabic, with sound and haptics plugin present. iOS: project and Codemagic workflow are ready, but no build has run (needs accounts, #19). |
| 9 | Analytics events are logged and exportable | **Met** | All required events plus Build mode and orientation data. Settings → Playtest → Export play data; `npm run summarize` combines files (unit tests). |
| 10 | All section 7 guardrails are respected | **Met** (review pending) | Fictional world and names; the player only defends. Intercepted threats burst into sparks; base hits only reduce the shield. No casualties, real weapons or gambling. The Independent Critic and Legal Advisor should still review before the test. |
| 11 | README explains how to build, run, add a stage and add a threat or defence through data | **Met** | README sections: Run it, Build for phones, Add a stage, Add a threat or defence, Build mode, Economy, Portrait and landscape. |

## Scope items added by the updated spec (section 3)

| Item | Status | Notes |
| --- | --- | --- |
| Tilted top-down 3D camera with pan, pinch zoom and full 360° orbit, plus "focus on threat" | **Met** (real-touch check of the battle twist pending) | "My city": one-finger pan, pinch, full twist, recenter. Battle: two-finger twist (all round) and pinch while one finger aims; 🎯 swings to the most urgent threat. |
| Build mode and Defense mode | **Met** | Build mode: buildings on plots (build and upgrade), and launchers on launch pads, chosen for every stage (0.15.0). Defense mode: the camera frames the whole view circle round the base, the radar is active, and launchers move between pads during a stage. Rearranging buildings between plots is not offered (each type is built once, #24). |
| 360° defence: threats from all sides, range / firing arc / blind spot, radar ring, edge arrows, coverage overlay, directions shown before each wave | **Partly** | 0.13.0: 8 directions; pads; range, sector and blind spot per launcher, shaded when selected; round radar with the next wave's directions; edge arrows for threats outside the view and for the next wave. Coverage overlay toggle (0.14.0): strong / weak / not covered. The radar turns with the view. |
| City scene: grid plots; 5+ variants each of houses, apartments and shops; school, hospital with ambulance, power station, water plant, helipad/airfield, park, fire station; roads with cars and buses; pedestrians; defence equipment; day/night | **Met** (0.16.0) | Power station and water plant are the Build mode buildings; everything else is the ready-made districts (render3d/CityDistricts.ts). Variety and placement are checked by tests. | Buildings have light, capped effects in battles. Cars, citizens and a 150 s day/night cycle; battles stay in daylight. |
| 3D performance: budgets documented, level-of-detail models, low/medium/high quality | **Met** (real-device numbers pending) | docs/PERF_BUDGETS.md; budgets checked by unit tests; LOD countryside chunks; Graphics setting. |
| Portrait and landscape layouts, both tested | **Met** (emulator, 0.18.0: all 5 stages won in both layouts; turning mid-battle pauses with a cover) | Both layouts play the same stage data; the same view circle fills the short side of the screen. Analytics compare the layouts so the playtest can choose. |
| Calculated interception (section 6A): meeting point, margin colour, hit chance, salvo, ammo and cost, Assisted / Standard / Expert, fire-control display, failure reasons, loss replay | **Met** (0.22.0; playtest check pending) | The maths is in a pure module with unit tests (margin, hit chance, salvo, "a red shot never succeeds", hit rate matches the shown chance). Every shot is calculated and recorded; salvos are on in stages 4–5; since 0.25.0 ammo is counted in every stage, with a free load per stage and extra interceptors bought at the city's Arsenal (kept between stages); cost is taught in stage 5. Fire-control display (0.21.0): predicted paths and impact points, meeting-point marker, margin colour with a word, live hit chance, ammo and cost, advisor tip. Assisted / Standard / Expert setting. Result screen (0.22.0): shots hit, and the top reasons why shots failed, each with a tip; a test checks that in real losses every failed order and every threat that got through has a reason. Loss replay (0.22.0): map and timeline (seen, launch, meeting point, city, margin). Checked in the browser in English landscape and Arabic portrait. Left for the playtest: can players explain a failed shot (#32). |
| Realistic, spatial audio (section 10 / build prompt 9): positional sound with falloff and Doppler, off-screen threats heard from their side, city ambience by time of day that goes quiet at a siren, adaptive layered music, calm callouts in Arabic and English (can be turned off, with subtitles), separate volumes for music / effects / voice / ambience, ducking, haptics, Sound intensity (Soft default), invented siren, licensed or original sounds in a register | **Partly** (0.23.0) | All built, with synthesised placeholder sounds (allowed for the prototype; register in docs/AUDIO_LICENSES.md, no third-party audio). The rules are unit-tested (17 tests), including "a callout's time is never more than the truth" for every threat in stages 1–5. Every sound path ran in the browser without errors. Left: listening on a real phone, feeling the vibration, and a recorded voice (the device speech voice is a stand-in and often missing on Android) (#3). |
| Original placeholder art only | **Met** | All models, icon and UI are original shapes drawn in code; no assets from other games. |
| Service interfaces and stubs (ads, purchases, cloud save, save, analytics, localisation) | **Met** | `src/services`. |
| Engine | Changed by agreement | Phaser 3 + three.js + Capacitor instead of Unity (chosen 2026-11-07, 3D added 2026-11-08). |

## Visual quality targets (section 9)

| # | Target | Status |
| --- | --- | --- |
| 1 | Varied terrain, diorama island edge | **Met** (0.17.0): grass tones, farmland rows, lake, river, paths, hills, beach, cliff and sea |
| 2 | Plots: build marker and preview; locked plots look different | **Met** (0.19.0): "+" markers, a selection ring, a see-through 3D preview before buying or upgrading, and locked plots with a striped cover and padlock that open with stage wins |
| 3 | Distinct buildings, streets and sidewalks, central landmark, 5+ variants | **Met** (0.16.0) |
| 4 | Warm sun, soft shadows, AO, grading, tilt-shift feel | **Met** with cheap stand-ins: warm light, soft shadows on High, baked AO patches, vignette, edge blur on High (#31) |
| 5 | Shield as a thin edge, no dome hiding the city | **Met** (0.14.0) |
| 6 | Consistent scale | **Met** (0.17.0): farm houses match the town's houses |
| 7 | Defences on clear pads, animated, range and arc shown when selected | **Met**: pads, aiming barrels, turning radar dish, glowing shield generator, range and sector |
| 8 | Safe-area HUD on every phone shape | **Met** (emulator 720×1600 both layouts, browser 375×812 and 16:9; very tall or wide phones still show bars, #12) |
| 9 | Constant small motion, upgrade animations | **Met**: traffic, buses, pedestrians, birds, flags, lamps, coast ripples; construction fence, pop-up and sparkles (birds, flags and ripples off on Low) |
| 10 | One consistent toy-like original style | **Met** (review by the 2D/3D artist still advised) |

## Deliverables (section 12)

| Deliverable | Status |
| --- | --- |
| Source code and project files | This repository (git, branch `feature/3d-view`). |
| Playable builds | Android APK: `builds/sky-shield-0.24.0-debug.apk`. iOS: TestFlight via Codemagic, instructions in README (not run yet). |
| Data files for 5 stages, 3 threats, 3 defences | `public/data/` (plus buildings and the boss). |
| README, CHANGELOG, KNOWN_ISSUES | Yes. |
| Test guide for the 30-player test | `docs/TEST_GUIDE.md`. |

## Before the 30-player test

1. Install the APK on the real test phones and repeat the frame-rate table (#1, #2, #3).
2. iOS build through Codemagic, if iPhones are part of the test (#19).
3. Native Arabic review (#6).
4. Content review by the Independent Critic, and Legal for consent with children.
