# Known Issues

State at 0.21.0 (milestone 21: fire-control display; device notes from 0.18.0). Numbers stay stable because other documents refer to them. See also [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md) for which acceptance criteria still need real devices or players.

## Needs real devices

| # | Area | Issue | Plan |
| --- | --- | --- | --- |
| 1 | **Builds** | **Android:** the 0.18.0 debug APK works on an Android 15 emulator set up as a budget phone (2 cores, 2 GB). All 5 stages were won on it by a scripted player in both layouts, in English and Arabic. It has **not yet run on a real phone**. **iOS:** no build yet. | Install `builds/sky-shield-0.18.0-debug.apk` on real phones, including the cheapest one available. For iOS, run the Codemagic workflow (#19). |
| 2 | **Performance** | Emulator measurements vary a lot: with the 0.18.0 city the boss stage measured 40–59 fps after a fresh emulator start, but 3–24 fps when the emulator ran on software rendering, after an hour of runs, or with a dev server busy on the host (docs/PERF_BUDGETS.md, "How to measure"). The emulator uses the PC's graphics card and CPU, so a real budget phone could be slower or faster. Software rendering (SwiftShader) was not re-measured for 3D, since no real phone lacks a GPU. | First check on the cheapest test phone: play stage 5 at each graphics level, in both layouts, with the test-hooks build (`?debug` line or `window.game.world3d.stats()`), and fill in the PERF_BUDGETS table. If Low is below 30 fps: fewer countryside chunks, lower-detail threats on Low, or a lower internal resolution. |
| 21 | 3D on real GPUs | Needs WebGL2; a phone without it shows the loading error. GPU cost (fill rate, shadows on High) is unproven on real phone GPUs. | As #2. |
| 3 | Audio | Synthesised placeholder audio; **nobody has listened to it yet** (the test browser runs hidden). | Listen on a real phone; adjust levels in `AudioService.ts`. Produced audio later via the same `IAudioService`. |
| 18 | Start-up time | 5.7 s to the menu on the emulated budget phone (0.18.0; 4.9 s in 0.12.0), or 9.2 s on the very first launch after the device boots. There is no progress indicator, only the "Loading…" text. | Add loading art (2D Artist); check on a real phone. |
| 29 | Save timing | Progress is saved in the WebView's localStorage, which Android writes to disk with a short delay. A change made less than about a second before the app is **force-stopped** can be lost (seen once with a settings change in testing). Normal closing (home, recents) takes longer and was fine in every test. | For release, move saves to Capacitor Preferences or files, then to the server-authoritative save the spec requires (section 12). |
| 22 | Emulator stability | The Android 15 emulator twice slowed down or showed "Process system isn't responding" (Android's own system process, under host load), and once closed by itself. This was never seen from the game. | Watch for app-level freezes on real phones. |

## Needs the playtest

| # | Area | Issue | Plan |
| --- | --- | --- | --- |
| 8 | Difficulty | Tuned against scripted players, who react instantly. Real children will find it harder. | Use win rate and drop-off from the playtest; adaptive help and Easy assist are the safety nets. |
| 32 | Calculated interception (0.20.0–0.21.0) | Shots aim at a selected threat and hit by the shown chance (section 6A), with a fire-control panel and three difficulty levels. Risks: two taps per shot (select, then fire) may feel slower than the old free aiming, and the panel adds reading during busy waves; young children may ignore the numbers and just tap twice. The scripted players read the numbers instantly. Stage 5's ammo is generous (about 30 % above what the scripted players use). The landscape panel was checked as text only (the test browser was hidden); portrait was checked on screen. There is no result-screen explanation or loss replay yet. | Milestone 22: failure reasons on the result screen and a loss replay. Playtest: watch whether players read the panel, use ×2, and can explain why a shot failed; compare win rates by `difficulty`. |
| 9 | Economy | Prices and rewards are placeholders. Clearing all 5 stages once buys about a third of all defence upgrades. | Balance Designer, using playtest data. |
| 30 | 360° balance and controls | Threats from every side, firing sectors and pads are new in 0.13.0. The stages were tuned only with scripted players, who move a launcher about once per wave and aim perfectly between moves. Real players must watch the arrows, drag launchers and aim at the same time, which may be too much for young children. The default view also makes threats smaller on screen than in 0.12 (it shows a whole circle round the city). | Watch for "lost track of where threats come from" and for missed drags in the playtest (TEST_GUIDE). Levers: wider long-range sector, slower threats, fewer directions per wave, or zoom (milestone 14). |
| 25 | Building balance | Building prices and effects are placeholders. The scripted players win every stage with or without a city, so they can't show how much the city helps. A full city costs 2,550 coins. | Balance Designer, using the playtest's `building_*` events, `cityBonusCoins` and win rates. |
| 27 | Portrait balance | Since 0.13.0 both layouts play the same stage data; only the camera framing differs (the same view circle fills the short side). Real players may still prefer one, for example because the launcher buttons are a row at the bottom in portrait. | Compare `byOrientation` in the playtest summary. |
| 10 | Tutorial order | Upgrades are taught by the "Upgrade defences" button after wins and the Workshop intro, not by stage 4 itself. | Check whether players notice it. |
| 11 | Colour-blind mode | Uses a well-known safe palette but hasn't been tried by colour-blind players or a simulator. | Include at least one colour-blind tester. |
| 24 | Build mode scope | Buildings go on plots; launchers go on the 8 launch pads, chosen in "My city" and dragged between pads during a stage. Each building type can be built once; five plots stay free. A chosen layout applies to every stage, including the tutorial ones; a player who moves the long-range launcher away from the north pad makes stage 1 a little harder (the arrows still show where to drag it). | Check `defense_placed` and stage 1–2 win rates in the playtest. If needed, ignore choices in stages 1–2. |
| 6 | Arabic | All Arabic text was written by the developer and has not had a native-speaker review (NTR-20). | Native review before the test. |
| 7 | Numbers in Arabic | Western digits (0–9) are used. Some markets prefer Eastern Arabic digits (٠–٩). | Decide per market (NTR-19). |

## Needs accounts or decisions

| # | Area | Issue | Plan |
| --- | --- | --- | --- |
| 4 | App id / name | `appId` is the placeholder `com.example.skyshield` and the name "Sky Shield" has no trademark search (NTR-17). | Choose the final id **before the first store upload**: it can't change afterwards. |
| 19 | iOS cloud build | `codemagic.yaml` is written but **has never run**: it needs the repository on a Git host, an Apple Developer account, an App Store Connect API key and the final bundle id. | Do the README "Cloud builds" setup, run the iOS workflow, fix anything it reports. |
| 5 | App icon / splash | Placeholder icon and splash (`tools/make-icons.mjs`), generated for all Android and iOS sizes. | Final art from the 2D Artist: replace `assets/*.png` and re-run `npx capacitor-assets generate` (README). |
| 17 | Android permissions | The APK requests `INTERNET` (a Capacitor default). The game makes no network calls. | Review before store submission with the Legal Advisor (data-safety form). |

## Known limitations (fine for the prototype)

| # | Area | Issue | Plan |
| --- | --- | --- | --- |
| 12 | Layout | The game area keeps a 16:9 shape (9:16 in portrait), so very tall or wide phones show blue bars on two sides. Workshop cards need a small scroll on ≈375 px tall screens. | Extending the 3D view under the bars is possible later. |
| 13 | Defence camera | Turning and zooming need two fingers, which young children may not find; 🎯 and the coverage toggle are one-tap alternatives. One-finger drag and tap were tested through Android's real input on the emulator (0.18.0); the two-finger twist and pinch could not be (adb sends one finger only) and still need a real touch screen. In landscape a threat at the top of the view passes briefly behind the HUD bar; edge arrows and the radar cover this. | Watch in the playtest whether players turn the view (`used_focus`, interviews). Test the twist on real phones (milestone 18). |
| 26 | City life | Cars and citizens follow fixed loops and pass through each other. Day and night run only in the city view and title screen (battles are always daytime). The districts (0.16.0) are decoration: their school, hospital and so on have no gameplay effect yet (spec: Protection Priority, City Happiness), and citizens do not walk to shelters at a siren. Low quality is at its static draw-call budget (40). | Gameplay links for districts after the playtest (World 2 scope). | More vehicle and citizen types, and routes between buildings, with the 3D Artist. |
| 31 | Visual stand-ins | Ambient occlusion and tilt-shift are cheap stand-ins (dark patches under buildings; an edge blur on High only), not real screen-space effects. Birds, flags and ripples are off on Low. Locked plots and the build preview were added in 0.19.0; with only 2 locked plots and 3 building types, a player rarely needs a locked plot yet. | Revisit with the artist; lock more plots if the city grows with World 2. |
| 23 | Texture creation | A texture created after start-up drew blank in the shared Phaser/three.js WebGL context. All 3D textures are therefore created at start-up. | Find the root cause if runtime textures are needed later. |
| 14 | Quit analytics | `quit_during_stage` with `reason: app_hidden` also fires when a player briefly switches apps and comes back (the game pauses and waits). | Read it as "interrupted"; compare with session notes. |
| 15 | Bundle size | 479 KB gzipped JavaScript (Phaser plus three.js); the APK is 6.0 MB. | A custom Phaser build could save about 130 KB later. |
| 20 | Dev dependency audit | `npm audit` reports 4 moderate findings in `@capacitor/assets` (a dev-only icon tool); the shipped app has 0 (`npm audit --omit=dev`). | Update `@capacitor/assets` when a fixed version is released. |
| 16 | Dev tooling | `window.phaser`, `window.__stage`, `?stage=` and `?debug` exist only in dev and test-hooks builds (stripped from normal builds). | None needed. |
