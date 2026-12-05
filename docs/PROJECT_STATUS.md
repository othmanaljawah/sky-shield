# Sky Shield: Project Status

**Version 0.29.0 · 2026-12-05 · branch `feature/3d-view` · pull request [#1](https://github.com/othmanaljawah/sky-shield/pull/1) into `main` (open, not merged)**

## الخلاصة

- **ما اكتمل:** World 1 كاملة. فيها 5 مراحل، وعرض ثلاثي الأبعاد، ودفاع من كل الاتجاهات (360°)، ومدينة تُبنى بالمباني والمنصات، ولوحة إطلاق محسوبة، ونظام صوت، وذخيرة مع مستودع لبيعها، والعربية والإنجليزية. وفي 0.26.0 صارت المدينة حيّة: 12 نوعاً من المركبات، وإشارات مرور، ومشاة يعبرون، وملعب، ومركز شرطة، وفندق، ومركز ترفيه، ولافتات تضيء ليلاً.
- **الفحوصات:** 235 اختباراً ناجحاً، و0 ثغرات في التطبيق المشحون. فاز لاعب آلي بكل المراحل على محاكي هاتف ضعيف، بمعدل 58 إلى 59 إطاراً في الثانية.
- **ما بقي:** لا يمكن إنجازه من هنا. يحتاج إلى أجهزة حقيقية وحسابات ولاعبين: تجربة على هاتف حقيقي، ونسخة iOS، ومعرّف التطبيق النهائي، ومراجعة عربية من متحدث أصلي، وتجربة لعب مع 30 لاعباً.

---

## 1. Where the project stands

| Area | Status |
| --- | --- |
| Code (everything Claude can do from this computer) | **Done.** The last review found no open bugs. |
| Automated checks | **Pass:** `tsc` clean, **235/235** tests, production build, `npm audit --omit=dev` 0 findings |
| Android | Debug APK 0.29.0 built (`builds/sky-shield-0.29.0-debug.apk`); dusk boss stage 51 fps on the emulator (0.28.0); 0.26.0 measured there: city view 59–60 fps; the living city costs no measurable frame rate in battle. **Not yet on a real phone.** |
| iOS | `codemagic.yaml` written, **never run** (needs accounts) |
| Acceptance criteria (spec) | 8 of 11 met, 2 partly met (real devices), 1 waiting for the playtest. See [ACCEPTANCE.md](ACCEPTANCE.md). |
| Visual targets | 10 of 10 met; cheap stand-ins for ambient occlusion and tilt-shift |
| Release readiness | **Ready for the closed playtest. Not ready for a public store release.** |

## 2. What the game has (0.7.0 → 0.29.0)

| Version | Feature |
| --- | --- |
| 0.7–0.12 | Real 3D view (three.js sharing Phaser's WebGL2 context), camera and graphics levels, Build mode on city plots, a living city with day and night, portrait and landscape layouts, first device pass |
| 0.13–0.18 | **360° defence:** threats on 8 compass lanes, 8 launch pads, firing arcs, ring radar, battle camera (turn, zoom, focus), launchers placed on city pads, decorative districts, island terrain, birds and flags, device pass |
| 0.19 | Locked plots and a see-through build preview |
| 0.20 | Calculated interception: hit chance from the meeting point and timing |
| 0.21 | Fire-control panel (select a threat, read the numbers, fire 1 or 2) and three difficulty levels |
| 0.22 | Failure reasons on the result screen and a loss replay |
| 0.23 | Audio system: 4 channels, positional sound, Doppler, ambience, layered music, siren, callouts with subtitles, haptics |
| 0.24 | Device pass: a GPU memory leak between stages found and fixed |
| 0.25 | **Ammunition in every stage and the Arsenal building** (packs kept between stages), polished city look, UX and accessibility pass (keyboard play, dialogs, city plot list), security hardening, start-up progress bar, Arsenal stock on the stage list |
| 0.29 | **Commendations** (optional goals per stage, paid once) and a **next-step card** on the result screen |
| 0.28 | **Detection and the radar station:** stages 4–5 at dusk detect threats later; a radar station sees further over its side of the sky |
| 0.27 | **Safe saves** (format upgrades, backup copy, nothing overwritten; phones save to a private file) and the **economy tool** (`npm run economy`) |
| 0.26 | **Living city:** 12 vehicle types with night lights, 6 routes, traffic lights at 16 junctions, spacing and merges; people crossing on a walk phase, waiting and sitting; stadium, police station, hotel tower and entertainment centre; self-lit signs and floodlights; closer city zoom |

Full details per release: [CHANGELOG.md](../CHANGELOG.md).

## 3. Measured results

| Check | Result |
| --- | --- |
| Unit and simulation tests | 235 tests in 29 files. A 3-minute traffic simulation at each quality level has no collisions and no gridlock. Every stage is won by careful and beginner simulated players on the free ammo load alone. |
| Boss stage, emulated budget phone (2 cores, 2 GB), Medium | 58 fps landscape, 59 fps portrait (0.24.0, fresh emulator, quiet host); 0.26.0: 49–50 fps with the host PC 55% busy, the same with or without the living city |
| Start-up on the emulated phone | 4.4–5.7 s |
| Static 3D scene (Low / Medium / High) | 14,890 / 26,164 / 29,302 triangles and 40 / 55 / 59 draw calls, all within budget (Medium budget raised to 27k in 0.26.0) |
| JavaScript download | 531 KB gzipped; APK about 6 MB |
| Security | 0 findings in the shipped app. 1 dev-only finding in the Capacitor CLI's `tar` (KNOWN_ISSUES #20). |

Frame rates come from the emulator (0.24.0 full pass; 0.26.0 city view and boss-stage comparison). A real phone may be faster or slower ([PERF_BUDGETS.md](PERF_BUDGETS.md)).

## 4. What is left, and who does it

All of these need something that isn't available from this computer.

| # | Task | Who | Notes |
| --- | --- | --- | --- |
| 1 | Review and merge pull request #1 into `main` | Owner | Claude merges only when asked |
| 2 | Install `builds/sky-shield-0.29.0-debug.apk` on real Android phones, including the cheapest one | Owner / test team | Fill in the PERF_BUDGETS table; play 20+ minutes in a row; listen to the sound; feel the vibration |
| 3 | Choose the final app id (replaces `com.example.skyshield`) | Owner | **Must be fixed before the first store upload.** Then update `capacitor.config.ts`, `build.gradle`, `project.pbxproj` and `codemagic.yaml`. |
| 4 | iOS build | Owner | Apple Developer account, App Store Connect API key, then run Codemagic ([CLOUD_BUILD_SETUP.md](CLOUD_BUILD_SETUP.md)). Never commit the `.p8` key. |
| 5 | Native Arabic review of all text | Native speaker | Includes digits (Western or Eastern Arabic) per market |
| 6 | 30-player closed playtest | Owner / test team | Follow [TEST_GUIDE.md](TEST_GUIDE.md); export play data; `npm run summarize`. It tunes difficulty, coin and ammo prices. |
| 7 | Legal check | Legal advisor | Name trademark search, store data-safety form, permissions (INTERNET, VIBRATE) |
| 8 | Final art and sound | 2D/3D artist, sound engineer | Icon, splash, loading art; recorded sounds and voices behind the existing audio interface |
| 9 | Backup beyond the device | Developer + owner | Saves are in a private file with a backup copy since 0.27.0. Still to decide: export/import or platform saves (Play Games / iCloud) for changing phones (docs/evolution P2-6) |

## 5. Key documents

| Document | What it covers |
| --- | --- |
| [README.md](../README.md) | Run, build for phones, add stages, threats and defences through data |
| [evolution/](evolution/README.md) | Audit, game design evolution, priorities, technical plan, release readiness and roadmap from 0.26.0; milestones 27–28 done in 0.27.0, the rest awaits approval |
| [ECONOMY_BASELINE.md](ECONOMY_BASELINE.md) | Coins, stars and ammo use per stage from `npm run economy` |
| [CHANGELOG.md](../CHANGELOG.md) | Every release in detail |
| [KNOWN_ISSUES.md](../KNOWN_ISSUES.md) | Open issues by area, each with a plan |
| [ACCEPTANCE.md](ACCEPTANCE.md) | Spec acceptance criteria and visual targets |
| [PERF_BUDGETS.md](PERF_BUDGETS.md) | Performance budgets and how to measure |
| [TEST_GUIDE.md](TEST_GUIDE.md) | Playtest guide |
| [UX_AUDIT_REPORT.md](UX_AUDIT_REPORT.md) | UX and accessibility audit |
| [CLOUD_BUILD_SETUP.md](CLOUD_BUILD_SETUP.md) | Codemagic and iOS setup |
| [AUDIO_LICENSES.md](AUDIO_LICENSES.md) | Sound sources and licences |
