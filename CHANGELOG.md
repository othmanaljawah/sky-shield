# Changelog

## 0.29.0 (commendations and the next-step card: milestone 30) — 2026-12-05
- **Commendations** (`src/core/commendations.ts`; `commendations` in each stage file): two or three optional goals per stage, each paid **once and in full**, also on a replay. 780 coins in all across World 1.
  - Goals: at most N interceptors; nothing reaches the city; no Slow time; accuracy of at least N%; win on Expert.
  - Values were set from the scripted players' results so each goal is reachable but not automatic: the careful player earns 25–55% of the non-Expert goals per game.
  - Shown on the result screen after a win (earned ◆, new ones with their coins) and as ◆◇ on the stage cards.
  - Saved in the profile (`commendations`; older saves simply have none).
  - Analytics: `commendationsNew` and `commendationCoins` on `stage_win` / `stage_fail`.
- **Next-step card** (`src/core/nextStep.ts`): after a loss or a win under 3 stars, the result screen suggests one concrete thing, with a button that opens My city or the Workshop directly. In order:
  - the Arsenal when the free load ran out (or a pack when it is built);
  - the radar station on a dusk stage;
  - otherwise the cheapest affordable upgrade of a launcher used in the stage, when shots were late, out of range or not strong enough;
  - after a loss with nothing else to point at, the power station.

  Bad luck gets no purchase suggestion. The card replaces the general "upgrade defences" button when shown.
- **Economy tool:** also reports how often each commendation is earned. Baseline updated.
- **Checks:**
  - 235 tests (10 new: rules, once-only payment, save, data validation, reachability, next-step order).
  - Browser, in Arabic and English:
    - won stage 1 twice; the second time earned "15 interceptors or fewer" and was paid 50 coins on top of the replay reward;
    - lost dusk stage 4 without a radar: the card suggested the radar station, and its button opened My city;
    - stage cards show the diamonds.
  - Build 531 KB gzipped. Debug APK: `builds/sky-shield-0.29.0-debug.apk`.

## 0.28.0 (detection and the radar station: milestone 29) — 2026-12-05
- **Dusk stages:** stages 4 and 5 are played in low light (`StageDef.dusk`), and threats are detected only within 520 units (`StageDef.detectRadius`) instead of from the edge of the map. Undetected threats show nowhere: not in the view, not on the radar ring, not as an edge arrow. The lane warnings still announce every wave's directions. Stages 1–3 are unchanged.
- **Radar station** (new building, 220 / 380 / 560 coins): at dusk it sees 40 / 80 / 140 units further over **the half of the sky on its side of the city** (its three lanes plus north and south; plots stand west or east). Only one can be built, so its side is a real choice. It is drawn as an operations hut and a lattice mast with a tilted dish (taller mast at level 2, a second dish and a beacon at level 3).
- **Radar ring:** on dusk stages it draws the edge of what the city detects, wider on the radar's side, and shows only detected threats.
- **Stage list:** a "Dusk" tag on stages 4–5, and a tip about the radar station while none is built.
- Analytics: `stage_start` records `cityRadar` (side and range).
- **Balance** (scripted players, 20 games per row, level 1; [ECONOMY_BASELINE.md](docs/ECONOMY_BASELINE.md)):
  - Stage 4 without a radar: careful 19/20 wins and 1.37 stars (was 2.80), beginner 18/20 and 1.06.
  - Stage 4 with a radar on the west side: careful 20/20 and 2.25–2.40 stars. On the east side: 1.50.
  - Stage 5 changes less: the east side helps a little.
  - The careful player ran out of the free short-range load in stage 4 in 35% of games, so the Arsenal now matters there.
  - Higher radar levels added little for the scripted players, who react instantly; the playtest will show whether people use the extra seconds.
- **Checks:**
  - 225 tests (7 new: coverage by side, detection, hidden threats, validation, dusk balance); 4 existing tests updated for the new building and the dusk stage 5.
  - Browser: stage list, building the radar, a dusk battle with the outline, Arabic.
  - Emulator: boss stage at dusk 51 fps for its first 25 s (0.26.0: 49–50 under the same host load).
  - Build 529 KB gzipped. Debug APK: `builds/sky-shield-0.28.0-debug.apk`.

## 0.27.0 (safe saves and the economy tool: milestones 27–28) — 2026-12-05
- **Saves are never reset silently** (`src/core/Profile.ts`, `saveMigration.ts`):
  - Older save formats are upgraded step by step (`MIGRATIONS`) instead of being thrown away. Before an upgrade, the original is kept once as `profile.v<n>`.
  - A save that can't be used (unreadable, not a profile, from a newer app, or a wallet log that fails its check) is kept aside as `profile.rejected` or `profile.unreadable`, and the last good copy (`profile.backup`, written at every start) is used instead. A new profile starts only when neither works, and the old data is still kept.
  - A `save_recovered` analytics event records when a save was restored, replaced or upgraded.
  - Settings → reset also clears the backup and the kept copies.
- **Phones save to a private file** (`src/services/NativeSaveService.ts`):
  - Saves move from WebView localStorage, which the system can clear, to `files/saves/*.json` in the app's data folder. Each file is written to a temporary file first and then renamed over the old one.
  - The first start after the update copies the old save across once; the old entry stays as a spare copy.
  - The web build keeps localStorage.
- **Economy tool** (`npm run economy`, `tools/economySim.ts`): plays every stage with the scripted players at launcher levels 1, 3 and 5, and reports wins, stars, length, coins, interceptor use against the free load, and everything there is to buy. Baseline in [docs/ECONOMY_BASELINE.md](docs/ECONOMY_BASELINE.md).
- Planning documents from the 0.26.0 audit: [docs/evolution](docs/evolution/README.md).
- **Checks:**
  - 218 tests (15 new: migrations, recovery cases, file saves, the economy tool); `tsc` clean; build 528 KB gzipped.
  - Browser: corrupt save → backup used, the text kept.
  - Emulator: updating over 0.26.0 moved the existing save (22,279 coins, every stage record) into a file, and a restart read it back. A file overwritten with garbage was kept aside and the backup used.
  - Debug APK: `builds/sky-shield-0.27.0-debug.apk`.

## 0.26.0 (living city: traffic, new buildings, night lights) — 2026-12-05
- **Traffic, rebuilt** (`src/render3d/Traffic.ts`, `Vehicles.ts`):
  - 12 original vehicle types: sedan, compact, SUV, sports car, pickup, van, taxi, delivery truck, police car, ambulance, fire engine and bus. Each has its own shape, glass, tyres and lights. Painted types take varied colours; service vehicles keep a fixed, unbranded livery.
  - Headlights, taillights and roof lights (police, ambulance, fire, taxi sign) glow at night.
  - Vehicles drive 6 routes over the street network, both ways round: the ring road, the school street, the hospital street, the east and west outer streets, and a long loop. They turn in smooth arcs instead of snapping round corners.
  - **Traffic lights** at 16 junctions cycle through green, yellow and red for each direction. Vehicles slow down and stop at the line on red, and drive through on yellow only when too close to stop.
  - Vehicles keep their distance to whatever is ahead on their own route, including through corners and merges. Where two meet, the one further into the merge goes first.
  - A 3-minute simulation at every quality level checks that no vehicle drives into another and that nothing gets stuck.
  - More cars: Low 8, Medium 14, High 20.
- **Citizens:**
  - people cross at the zebra crossings during a walk phase, when every light is red;
  - people wait at the bus stop, sit on the park benches and at cafe tables, stand by the fountain, the stalls, the stadium gates, the hotel and the cinema;
  - different heights (children too) and skin tones.
- **New buildings:**
  - a **stadium** with a pitch, running track, two-tier stands in team colours, roof canopies and floodlight masts;
  - a **police station** with a car park and two patrol cars, on the hospital street, which now runs on to the east outer street;
  - a **hotel tower** with glass corners, a rooftop pool, a lit crown sign and a drop-off canopy;
  - an **entertainment centre** with a dome, a glowing marquee and a forecourt on the west outer street.
- **Night:** shop signs, the mall sign, the marquee, the hotel sign and the stadium floodlights light themselves. The hospital and school streets got street lamps on Medium and High.
- **Camera:** the city view can zoom in more than twice as close (minimum distance 240 instead of 520), close enough to watch the cars and people.
- **Performance:**
  - Lamp heads are cheaper (lanterns instead of spheres).
  - Static scene: Low 14,890 / Medium 26,164 / High 29,302 triangles, with 40 / 55 / 59 draw calls.
  - The Medium static triangle budget rose from 25,000 to 27,000 (see `docs/PERF_BUDGETS.md`, "Living city").
  - Emulator (Medium, landscape, host PC busy): city view 59–60 fps by day and night; in the boss stage, hiding the living city made no measurable difference (50 / 50 and 49 / 42 fps). Traffic and people take 0.14–0.5 ms per frame. Debug APK: `builds/sky-shield-0.26.0-debug.apk`. Not yet on a real phone.
- **Tests:** `tests/milestone26.test.ts` covers vehicle models, light cycles, stopping at red, rounded routes, gridlock-free and collision-free traffic, new buildings on free ground, and citizen spots. 203 tests in all.

## 0.25.0 (ammunition, the Arsenal, city look, UX pass) — 2026-12-04
- **Ammunition and the Arsenal:**
  - every stage now counts interceptors; each launcher button always shows how many are left (warning colour below 6, red at 0, and read out by screen readers);
  - each stage gives a free load per launcher (the existing `ammo` values), still enough to win every stage with careful shots (beginner and careful simulated players win 5 or 6 of 6 seeds);
  - new city building, the **Arsenal** (200 / 350 / 550 coins): a warehouse with an arched roof, roll-up doors and supply crates; its panel sells packs (long range: 10 for 40 coins, short range: 30 for 30) and stores 2 / 4 / 6 packs of each type;
  - bought interceptors are kept between stages and used only after the free load runs out; what was used is taken out of store when the stage ends or is left;
  - stage 5 keeps the cost lesson (cost chip and "save interceptors" advice) under a new `fireControl.cost` flag, so stages 1–4 don't show it;
  - new analytics event `ammo_bought`; new save field `ammoStock` (older saves start at 0);
  - the counter sits on a small second line under the launcher's name, so buttons stay as narrow as before; in portrait the fire panel now sits above the launcher dock's real height (it could cover a second row of buttons on 360 px phones in stages 3–5);
  - stage 1's tip says what the number on the button means; stage 5's tip now introduces cost instead of "limited in this stage"; Arabic stock text reads "10 من 20".
  - the stage list shows what the Arsenal holds (once it is built), and says "Running low" with where to buy more when a type has less than one pack left; the Arsenal's effect line in Arabic no longer needs a plural form ("عدد الحزم في المخزن لكل نوع: 4").
  - before the Arsenal is built, the stage list suggests building one once stage 4 is open and the player can afford it.
- **Dependencies:** Capacitor 8.6.3, Vite 8.4.1, Vitest 5.1.2 (patch updates in range) and `npm audit fix` for dev-only tools; the shipped app still has 0 audit findings.
- **Start-up progress bar** under the "Loading…" line: a sweep while the code downloads, then real steps (data, language, 3D city).
- Checked on the Android 15 budget-phone emulator (debug APK 0.25.0): city look, building the Arsenal, buying a pack, and the counters in stage 5, in Arabic portrait.
- **City look, more polished** (one shared palette in `src/render3d/palette.ts`):
  - light stone and plaster facades, natural roof colours (terracotta, slate, copper green), bright colour kept for small accents; calmer grass; everyday car colours;
  - new facade texture: floor bands, framed windows with mullions and sky-tinted glass; at night only some windows are lit, at different strengths;
  - downtown towers with a darker plinth, flat roofs behind a parapet, rooftop plant, and stepped crowns on the tallest (same height limit under the threats);
  - darker asphalt with dashed centre lines on the ring road and district streets, merged into the ground mesh (no extra draw calls);
  - build plots are paved lots with a kerb and joints; the player's houses, apartment block and power station gained windows, plinths and parapets.
  - Static scene: Low 14,858 / Medium 24,602 / High 27,410 triangles and one draw call fewer, all inside the budgets.
- **UX and accessibility pass** (see `docs/UX_AUDIT_REPORT.md`):
  - **My city → ☰ Choose from a list:** every plot and launch pad as a list (what stands there, or which stage opens it), so the city can be built without pointing into the 3D view: by keyboard, with a screen reader, or by anyone who finds the plots hard to hit. Building cards preview by keyboard too.
  - The game can be played with the keyboard alone: **T** selects the next threat by urgency, Space fires, **Esc** / **P** pauses and resumes. HUD buttons (Fire, Focus, coverage, launchers) now also respond to Enter/Space when focused.
  - **🎯 Focus** also selects the most urgent threat, so Focus then Fire works without hitting a moving target.
  - Pop-ups (tips, pause, results, replay) are announced as dialogs, take keyboard focus and keep the HUD behind them out of reach. Focus lands on the dialog, not a button, so a held Space can't press "Next".
  - Locked stages say what opens them ("Win stage 1 first", and a message when tapped), stay readable, and can be reached by keyboard and screen readers.
  - Result screen: "No interceptors were fired" instead of "Shots: 0 of 0 hit", and the tip now says how to fire.
  - The first stage tip is three short numbered steps; the My city and Workshop first-visit tips are short lines too. The coin counter is a dark square tag so it no longer looks like a button. The Settings header (Back) stays in view while scrolling.
  - Clear keyboard focus ring; shield bar reports its level to screen readers; language buttons report which is selected; emoji in button labels are not read out; the loading text is one centred line.
- **Tests:** time-out raised to 20 s so the full-stage simulation tests don't time out on a busy machine.
- **Analytics:** on `stage_win` / `stage_fail` the number of callouts said is now `calloutsSaid` (it was `callouts`, the same key as the on/off setting on `stage_start`). Exports from 0.23.0 and 0.24.0 builds still carry the count as `callouts` on those events.
- **Analytics:** `used_salvo` is counted only when the stage allows a two-interceptor salvo (Shift+Space in stages 1–3 fires one and no longer counts).
- **Sound:** threat hums fade out even when the silence arrives while sound is resuming from the background (they kept playing over the pause menu); the scheduler writes mix, ambience and music levels only when they change, with a slower, smoothed wind and crowd wobble.
- Fixes from the 0.24.0 code review: radar pings for every direction of a wave, the callout chirp follows the voice volume, speech voices loaded early, hums and the shield hum stopped after fading, "jammed" only when jamming pushed a good chance below the line.

## 0.24.0 (milestone 24: device pass) — 2026-11-12
- **Emulator pass** (Android 15 budget-phone emulator, test-hooks build, scripted player that reads the fire-control numbers):
  - all 5 stages won in portrait (English) and landscape (Arabic), with sound running, callout subtitles shown, result screens and no page errors;
  - boss stage on Medium after a fresh start: **58 fps landscape, 59 fps portrait** (0.8 % slow frames); start-up 4.4–5.2 s; memory 114 MB;
  - sound costs nothing measurable (Web Audio running vs suspended, alternating);
  - Android WebView has no speech voice, so callouts are the radio chirp plus subtitles there (as planned); the Haptics plugin is present.
- **Fixed: a GPU memory leak between stages.** Each stage left about 60 geometries and materials behind (threat, launcher and blast models were removed but never freed), and long sessions slowed down (25 → 10 fps over four boss-stage starts on the emulator). New `disposeModel` frees them; the city's launcher models use it too. Counts now stay flat stage after stage. Changing the graphics level was checked and does not leak.
- Docs: PERF_BUDGETS "Device pass (0.24.0)", KNOWN_ISSUES #1, #2, #22, ACCEPTANCE criteria 2, 7 and 8.
- Tests: 182 (1 new in `tests/milestone24.test.ts`: disposal frees a model's own geometry and materials and keeps the shared ones).

## 0.23.0 (milestone 23: the audio system) — 2026-11-12
- **Audio manager with four channels:** music, effects, voice and ambience, each with its own volume in Settings → Sound. Warning cues (siren, margin alert) skip ducking; a limiter keeps bursts from clipping.
- **Realistic, spatial sound** (placeholder synthesis, no files):
  - launch whooshes, mid-air bursts with a crack and a boom, a round thud on shield hits, radar pings;
  - effects come from where they are on screen, follow the turned or zoomed view, fall off with distance and are muffled (never silent) off screen;
  - the four threats nearest the city hum from their direction with a gentle Doppler shift (±6 % at most).
- **Ducking:** callouts duck music, ambience and effects so explosions never drown out the voice; margin alerts and the siren duck too.
- **City ambience:** wind, traffic and passing cars, crowd, birds, crickets and a rare distant bell; it changes with the day/night clock, thins out in battle and goes quiet under the siren.
- **Adaptive music:** five layered stems. Calm in the menu, calmest in "My city", building with the wave in a stage; short victory and gentle defeat themes.
- **Invented siren:** a stepped three-note chime (no sweep, no two-tone alternation), on the first wave and when the boss comes.
- **Radar and fire-control callouts** with subtitles: approach direction and an honest "about N seconds" at each wave (a test checks it is never more than the truth for every threat in stages 1–5, and it counts down if a callout waits), Big Carrier, last wave, shield low, and "too late for that one" with a margin alert when the selected threat turns red. A radio chirp plays, and the device's speech voice is used where it has the language (stand-in for a recorded voice).
- **Haptics:** light vibration for launches and impacts (Capacitor Haptics 8.0.2 on phones; `navigator.vibrate` in browsers).
- **Settings → Sound:** music, effects, voice callouts and city sounds volumes; Sound intensity Soft (default) / Normal / Full; radar callouts, subtitles, Clear mix (hearing-friendly) and vibration toggles. Older saves get the defaults.
- `src/core/audioMix.ts` (pure rules), `src/services/AudioService.ts` (rewritten), `src/services/HapticsService.ts`, `src/scenes/StageAudio.ts`.
- **License register:** `docs/AUDIO_LICENSES.md` (every sound is original synthesis; no third-party audio).
- **Analytics:** `stage_start` adds `audioIntensity` and `callouts`; `stage_win` / `stage_fail` add `callouts` (how many were said; renamed `calloutsSaid` after 0.24.0).
- Tests: 181 (17 new in `tests/milestone23.test.ts`).

## 0.22.0 (milestone 22: failure reasons and the loss replay) — 2026-11-12
- **Every failed interception is explained** (section 6A fairness rule). The result screen shows "Shots: X of Y hit", how many threats reached the city, and up to three reasons with a count and a tip each:
  - too late, low hit chance, missed at good odds, jammed (not used in World 1), hit but not stopped;
  - out of range, blind spot, out of interceptors, launcher reloading (the last refused order at a threat that then got through);
  - nothing fired at it.
- **Loss replay** (teaching tool). After a loss, "▶ Watch what happened" replays the last (up to three) threats that damaged the shield on a small top-down map: the threat's flight, the launcher, the interceptor flying to the meeting point (marked in the margin colour), and the impact. A timeline under it marks seen, launch, meeting point and city, with the margin drawn between meeting point and city. The panel names the reason and a tip. Previous / Next / Play again / Back.
- `StageSim` now records every threat's flight (`tracks`: samples every 0.25 s, when it came into view, how it ended, damage) and where each order was launched from and sent (`ShotRecord.fromX/fromY/meetX/meetY/flightTime/timeToImpact`).
- `src/core/debrief.ts`: pure functions (`debrief`, `shotFailReason`, `incidentReason`, `replayIncidents`, `timelineOf`, `trackAt`, `interceptorAt`), with tests. `src/ui/replay.ts` draws the replay as SVG.
- **Analytics:** `stage_win` / `stage_fail` add `reachedCity` and `fail_<reason>` counts; new `replay_watched` event. `npm run summarize` adds `fireControl.failReasons`, `replaysWatched` and `playersWhoWatched`.
- The loss tip now teaches the margin instead of "aim ahead".
- Tests: 164 (12 new in `tests/milestone22.test.ts`, including "in real losses, every failed order and every threat that got through is explained").

## 0.21.0 (milestone 21: the fire-control display) — 2026-11-12
- **Select, read, fire.** Tapping a threat selects it (a pulsing ring); tapping it again, or pressing **Fire**, launches one interceptor. **Fire ×2** sends a salvo where the stage allows it (stages 4 and 5). Desktop: Space and Shift+Space. Hold-to-fire is gone.
- **Fire-control panel** (bottom centre in landscape, above the launcher row in portrait). It shows:
  - the threat and the launcher;
  - "Lands in" and "Interceptor" times;
  - the margin, with its colour and a word (Comfortable / Tight / Too late), so colour is never the only cue;
  - the hit chance, and the chance with ×2;
  - in stage 5, interceptors left and cost against the threat's value;
  - a status line (reloading, blind spot, out of range…) and the fire buttons.
- **On the battlefield:** a dashed predicted path and an impact mark for every threat in view; the selected one is brighter. The meeting point of the selected launcher is drawn in the margin colour (white in Expert).
- **Difficulty setting** (Settings → Fire-control help), saved with the profile; older saves get Assisted.
  - **Assisted** (default): adds an advisor tip and picks the best launcher when a threat is selected. If the chosen launcher can't reach the target or is reloading, the shot goes to a ready one.
  - **Standard:** the same numbers, no tips, your own launcher choice.
  - **Expert:** only the two times.
- **Advisor tips:** fire now, fire two, wait for green, too late (use Shield), switch launcher, move a launcher, save interceptors (costly shot at a small threat when ammo is limited), interceptor on its way.
- **No misleading numbers:** a shot that can't be fired hides its margin and hit chance and says why.
- `src/core/fireControl.ts`: pure display logic (`fireControlView`, `advise`, `suggestedLauncher`), with tests.
- **Analytics:**
  - `stage_start` adds `difficulty`.
  - `stage_win` / `stage_fail` add `difficulty`, `shotOrders`, `interceptors`, `shotsHit`, `shotsMissed`, `shotsTooLate`, `costSpent` and `used_target` / `used_salvo`.
- Hints for stages 1, 2, 4 and 5 teach the panel, the quick double tap, salvos and the ammo counter (EN and AR).
- In portrait the coverage legend moved to the top corner opposite the radar (the panel now sits above the launcher row).
- Tests: 152 (10 new in `tests/milestone21.test.ts`).

## 0.20.0 (milestone 20: calculated interception) — 2026-11-12
- **Interception is now a calculation** (build prompt section 6A). There is a new pure module, `src/core/intercept.ts`, with unit tests. It works out:
  - time to impact, meeting point and flight time;
  - the margin, coloured green, yellow or red (thresholds in data);
  - the hit chance: accuracy × range × maneuver × jamming, clamped to 5–95 %;
  - the chance for a salvo of two: 1 − (1 − p)².
- **A red margin is always 0 %.** A red shot never succeeds; a test proves it.
- **Shots aim at a threat, not a point.** `StageSim.solution()` gives the numbers for any launcher and threat, and `bestSolution()` picks the best launcher. `fireAtThreat()` fires one or two interceptors at the meeting point.
- **Hits are decided at launch from the shown chance.** A test checks that the hit rate matches the shown chance over 300 shots. A miss bursts beside the target and never damages it.
- **Every order is recorded** in `StageSim.shots` with its margin, chance, cost and outcome (`hit`, `missed`, `too_late`, `target_gone`), ready for the result screen and replay in milestone 22.
- **New data:**
  - `firecontrol.json`.
  - Interceptors get `launchDelay` and `shotCost`, and each level gets `accuracy` and `ammo`.
  - Threats get `maneuver`.
  - Stages get `fireControl: { salvo, ammo }`. Salvos are on in stage 4; salvos and limited ammo in stage 5.
  - A salvo takes 1.6× the reload, so it is safer but not simply twice the fire.
- **Interim controls (until milestone 21's fire-control panel):**
  - Tapping a threat fires the selected launcher at it, and tapping empty sky does nothing.
  - "Missed" and "Too late" appear where a shot fails.
- **Balance:**
  - Hit chances made late stages harder. Long-range now reloads in 1.1 s (was 1.4 s).
  - Fast rockets have 14 hp, so rapid fire is a poor tool against them.
  - Accuracy: short-range 0.84–0.92, long-range 0.90–0.94.
  - Drones have maneuver 0.1.
  - Stage 5 ammo: 120 short-range, 36 long-range.
  - The scripted players now read the margin, wait for green when there is time, and fire salvos at heavy targets. Both still win all five stages, and the later stages stay harder.
- Hints for stages 1 and 5 rewritten (EN and AR): tap a threat to target it; interceptors are limited in stage 5.
- Tests: 142 (15 new in `tests/milestone20.test.ts`); older tests now target real threats instead of empty sky.

## 0.19.0 (locked plots and the build preview) — 2026-11-09
- **Locked plots:** a plot can wait for a stage win (`unlockAfter` in `buildings.json`). Plot w4 opens after stage 2 and e4 after stage 4; six plots stay open from the start.
  - In Build mode a locked plot has a grey striped cover and a turning padlock instead of the "+" marker.
  - Tapping it says which stage to win. Building there is refused (`plot_locked`).
  - A building already standing on such a plot (older saves) keeps working.
- **Build preview:** selecting an empty plot shows the first offer as a see-through, gently pulsing building. Tapping another card shows that one instead (the card gets a blue frame and 👁).
  - On a built plot, tapping the card shows the next level, with the current model hidden behind it. Right after a purchase the new building pops up without a ghost over it.
- **The camera glides** so the selected plot sits in the free screen above the Build panel (both layouts, any camera angle). Touching the screen stops the glide.
- Visual quality target 2 is now met. New tests: `tests/milestone19.test.ts`.

## 0.18.0 (milestone 18: device pass for the 360° city) — 2026-11-09
- **Device pass on the emulated budget phone** (Android 15, 2 cores, 2 GB, 720×1600, host GPU), after a fresh emulator start:
  - Boss stage: **landscape 59 / 59 / 54 fps** (Low / Medium / High); **portrait 48 / 50 / 40 fps**. The game's own work is 2.1–3.7 ms a frame.
  - 0.12.0 measured 43 / 39 / 45 and 30 / 34 / 34 on the same emulator.
- **Start-up:** 5.7 s to the menu (0.12.0: 4.9 s). Building the island, districts and city takes about 0.2 s of that.
- **All 5 stages won by the 360° scripted player** in landscape (English) and portrait (Arabic). It moves launchers between pads and aims through the real game loop.
- **Real touch through Android input:**
  - Dragging a launcher moved it to the free pad under the finger.
  - A tap inside its new sector fired, and a tap into its blind spot was refused.
- **Turning the phone mid-battle** paused the stage and showed the "turn back" cover. A chosen pad layout, coins and progress survived a force-stop.
- **Lessons for measuring,** written into docs/PERF_BUDGETS.md:
  - The emulator once started on software rendering (SwiftShader: 3–13 fps).
  - It slows down over a long session (11–24 fps with the game's work unchanged).
  - A running dev server took 1.5 cores of the host.
  - Restart the emulator with `-gpu host`, stop other work, and check the renderer before measuring.
- Builds: `builds/sky-shield-0.18.0-debug.apk` (6.0 MB) and `-test-hooks.apk` for QA.
- Docs: ACCEPTANCE, KNOWN_ISSUES and PERF_BUDGETS updated for 0.18.0.

## 0.17.0 (milestone 17: visual quality targets) — 2026-11-08
- **A diorama island** (`src/render3d/Terrain.ts`): the city sits on an island with a wavy coastline, a sandy beach and a two-tone earth cliff dropping to a turquoise sea with shallows. All of it is one ground mesh, no more draw calls than the old flat field.
- **Varied land:**
  - Five grass tones in patches.
  - Farmland with darker crop rows.
  - A lake with a sandy edge, and a river to the sea.
  - Dirt paths from the district streets.
  - Soft hills.
  - Trees and farm houses only stand on open land: never in water or on hill tops.
- **Consistent scale:** farm houses now match the town's houses (they were bigger before), with coloured roofs.
- **Soft shadows under buildings** (baked ambient occlusion: darker patches round downtown blocks, district buildings and farm houses). The sun is warmer against a cooler sky, and on High the sun shadows are soft.
- **Miniature look:** a soft vignette (lighter in battle). On High, outside battles, a gentle blur at the top and bottom edges (tilt-shift).
- **Constant small motion:**
  - Birds circle high over the city (Medium/High). They are hidden in battle so nothing is mistaken for a threat.
  - Plain coloured flags wave on six poles (Medium/High).
  - A foam ring breathes along the coast (Medium/High).
  - Street lamps shimmer at night.
  - Long-range launchers have a turning radar dish, and a ready shield generator glows softly.
- **Building animations:** a construction fence goes up round the plot, the building pops up, and sparkles burst (also when a launcher is placed on a pad).
- Budgets still hold (static: Low 40 calls / 14.4k triangles, Medium 48 / 23.5k, High 50 / 26.3k). New tests: island size, open land, extras by quality, birds and flags, the construction fence.

## 0.16.0 (milestone 16: a living, ready-made city) — 2026-11-08
- **Districts round the ring road** (`src/render3d/CityDistricts.ts`), all original, with no real brands or places:
  - **South:** streets of houses and the school, with its playground, sports field, pennant, bus stop and a parked school bus.
  - **North:** apartment blocks, shops, a mall with its car park, and the hospital. The hospital has a helipad marked "H" and a parked ambulance.
  - **East:** the fire station with its fire engine, a park with a fountain, trees and benches, and office towers.
  - **West:** a street of shops and homes. A small airfield lies further out, with a runway, control tower, hangar and a propeller plane.
  - **A clock tower** stands as the landmark at the heart of downtown.
- **Variety:**
  - At least 5 types each of houses (cottage, long house, two storeys, modern flat roof, L-shape), apartment blocks (5 heights with balconies, water tanks, a roof garden or a stepped top) and shops (corner shop with awning, cafe with umbrellas, market stalls, office block, round-sign shop, plus the mall).
  - Colours and small turns vary between neighbours.
  - Signs and awnings are plain colour panels.
- **Streets:** sidewalks on both sides of the ring road, side streets into each district, and zebra crossings.
- **More life:**
  - Buses: Low 1, Medium 2, High 3. One school bus runs through the school street, a city bus runs the ring road and another runs the north side.
  - Some citizens now walk the sidewalks.
- **Same draw calls:** every building, sign and street joins the scenery's existing merged meshes. On High it draws 50 static calls, the same as before; buses add 2. The countryside now keeps out of the districts and the airfield.
- **Buildings stay below the threats' flight height** (tallest district block 118 units; clock tower about 140; threats fly at 160). They never hide a threat.
- On Low, district trees are single cones, to stay inside the static triangle budget.
- New tests: 5+ variants per type, every special building present, heights, nothing on the ring road or inside it, identical every launch, lighter on Low.

## 0.15.0 (milestone 15: defences in Build mode) — 2026-11-08
- **Choose where your launchers start.** In "My city", tap one of the 8 round launch pads by the city and pick which launcher starts there in every battle.
  - A launcher placed on a taken pad swaps places with the one already there.
  - "Let each battle choose" returns a launcher to the stage's own pad.
  - Launchers can still be dragged between pads during a battle.
- **The city shows your launchers** on their pads, with barrels facing the side they cover. The selected launcher's reach is drawn on the ground. A launcher pops up when it moves. The city's copies hide during battles, which draw their own.
- **Stages use your layout:** your chosen pads first, then the stage's own pads, then free pads. Never two on one pad.
- Saves keep the layout (`defensePads`; older saves simply have none). `world1.json` gains `defaultPads`, where launchers stand in the city before you choose.
- Analytics: `defense_placed` (defenseId, pad or `auto`).
- The city intro and help line mention launch pads (English and Arabic). New tests: saving and swapping, stage loadouts with choices, coverage after a choice, the city layout, and pad taps.

## 0.14.0 (milestone 14: the 3D defence view) — 2026-11-08
- **Turn the battle view all the way round** with a two-finger twist, and **zoom** with a pinch. One finger still aims, fires and drags launchers; while two fingers are down, firing stops. Desktop: mouse wheel to zoom; Q / E or the arrow keys to turn and zoom.
- **Focus on threat (🎯):** swings the camera so the most urgent threat (the one that reaches the city soonest) is at the top of the screen. When zoomed in, it also slides the view toward the threat. With nothing in the air, it looks toward the next wave.
- **Coverage overlay (◍):** colours the area round the city by how many launchers can hit it: strong (2 or more), weak (1) or not covered. It updates when a launcher moves. The colours are safe for colour-blind players, and a legend shows while it is on.
- **The radar turns with the camera**, so its top is always the top of the screen.
- **No dome over the city.** The shield is a thin glowing edge that brightens with the shield level. The dome appears only while the Energy Shield is on, or for a moment when the city is hit.
- **"My city" turns all the way round too** (the ±40° limit is gone).
- Every stage starts from the full, unturned view. Stage 3's hint mentions turning and focus.
- Analytics: `used_focus` and `used_coverage` counts are now in stage results, next to `used_moved` (launcher moves).
- New tests: focus from every side in both layouts, taps after turning, zoom limits, reset per stage, coverage colours, and no dome at rest.

## 0.13.0 (milestone 13: defence from every direction) — 2026-11-08
- **Threats now come from all sides (360°).** The battle is a round map seen from above, with the city at the centre. Threats appear on 8 compass directions and fly straight at the city.
- **Launch pads round the city.** Defences stand on 8 pads. Drag a launcher to another pad; free pads light up while you drag. A move costs half a second of fire.
- **Range, firing sector and blind spot** for each launcher (`arcDegrees`, `minRange` in `defenses.json`):
  - Short-range covers all round, but not far.
  - Long-range covers a 150° sector facing away from the city, and cannot hit anything within 90 units of itself.
  - Where a launcher stands decides which sides it covers. No single launcher covers everything.
  - The shaded area around the selected launcher shows what it can hit. Tapping outside it says "Blind spot" or "Out of range".
- **No surprise attacks.** Before each wave, pulsing arrows at the edge of the view and marks on the radar rim show every direction it will come from. Arrows at the screen edge also point at threats outside the view.
- **Round radar** in a bottom corner (top corner in portrait), wider than the camera's view.
- **The five stages were redesigned for 360°:**
  - Stage 1: one direction only.
  - Stage 2: threats from new sides, which teaches moving launchers.
  - Stages 3 to 5: more directions at once.
  - Balance numbers were rescaled for the new view (speeds, ranges, blast and hit sizes). The boss has 100 HP and armour 4.
- **Portrait and landscape now play exactly the same stage data.** Only the camera framing differs: the same view circle fills the short side of the screen. The derived portrait content (`toPortrait`) is gone. In portrait, the launcher buttons are a row along the bottom.
- **3D view:**
  - The defence camera looks down at 56° and fits the view circle to any screen shape.
  - Taps are cast to the threats' flight height, so they land exactly on what the player sees.
  - The downtown is now round, under a round dome, and kept below the flight height.
  - Citizens walk round the dome.
  - Launchers turn toward each shot.
- Scripted test players now also move launchers toward uncovered threats (about one move per wave), and still win every stage. New tests cover the firing sector and blind spot, pad moves, the camera framing in both layouts, and turning taps back into map points.

## 0.12.0 (milestone 12: device pass, playtest candidate) — 2026-11-08
- **Device pass on the emulated budget phone (Android 15, 2 cores, 2 GB):**
  - All 5 stages played through by a scripted player in landscape (English) and portrait (Arabic); all won.
  - Boss stage measured at every graphics level in both layouts.
  - Saves survived force-stops; turning the phone mid-stage was tested; start-up time, memory and APK size measured.
  - Numbers are in docs/PERF_BUDGETS.md.
- **Fixed:** after turning the phone, the game canvas could stay fitted to the old screen shape (only 231×412 px on a 412×915 screen), because the WebView reported the new size late. The canvas is now re-fitted after each turn.
- **New:** `docs/ACCEPTANCE.md`, the status of every acceptance criterion and scope item in the build prompt.
- **KNOWN_ISSUES rewritten into groups:** needs real devices, needs the playtest, needs accounts or decisions, and known limitations. It now also records how much the emulator's numbers vary and a small save-timing caveat (#29).
- Measured on the emulated budget phone:
  - Start-up: 4.9 s to the menu (9.6 s on the first launch after boot).
  - Memory: about 112 MB.
  - APK: 6.0 MB.

## 0.11.0 (milestone 11: portrait and landscape) — 2026-11-08
- **The game now plays both ways.** Hold the phone upright or sideways; the menus, city view and stages follow.
  - Android: `fullUser` orientation, which respects the phone's rotation lock.
  - iOS: portrait is added to the supported orientations.
- **Portrait play area: 900×1600**, derived automatically from the landscape stages (`src/core/orientation.ts`). Stages are still written once.
  - On the same phone, threats, blasts and tap targets are the same size on screen in both layouts.
  - Across the screen, positions (launchers, spawn lanes, swarm spread) are squeezed to fit.
  - Up the screen there is more sky. Threat speed, interceptor speed and range are stretched by the same factor (1.65×), so a threat takes exactly as long to reach the city and launchers cover the same share of the sky.
  - Tests check this, and that scripted players win every stage in portrait in about the same time as in landscape.
- **Turning the phone during a stage** pauses it and shows "Turn your phone back the way it was" (each attempt keeps the layout it started in). The menus, the result screen and the next attempt follow the new layout.
- **Portrait screens:**
  - The HUD puts the radar on its own full-width row, and warning arrows sit just under it (measured, so they work in both layouts).
  - Stage select uses three columns, the Workshop one column, and the city panels stack.
- The 3D camera reframes for the tall play area. Fixed: the sky above the horizon was black (the clear colour is now set every frame in the shared GL context).
- **Analytics:**
  - `stage_start`, `stage_win`, `stage_fail` and `quit_during_stage` include `orientation`.
  - `npm run summarize` adds a portrait-vs-landscape table (players, starts, wins, fails, quits, win rate).
- Emulated budget phone, boss stage, portrait, Medium, full city: 55 fps, 2.5% slow frames.
- 100 unit tests, up from 94.

## 0.10.0 (milestone 10: living city) — 2026-11-08
- **Roads around the city block:** side roads and a back street join the front road into a loop, with street lamps along them.
- **Traffic:** small cartoon cars in eight colours drive the loop in both directions, on the right-hand lane. Their headlights come on at night.
  - During battles they keep off the front road, where the launchers stand.
- **Citizens** stroll round the paved square with a little bounce in their step.
- **Day and night** in the city view and on the title screen. One cycle lasts 150 s: half of it is full day, then dusk, night and dawn, with smooth changes.
  - At night the sky darkens, lights dim and windows glow warm yellow.
  - Street lamps light up and the dome glows a little brighter.
  - **Battles are always in daylight**, so threats stay easy to see.
- **Cost is low on every quality level:**
  - All cars and all people are drawn with 6 instanced meshes in total.
  - Low has 6 cars and 12 people, Medium 10 and 24, High 14 and 36.
  - The world's draw-call budgets rose by 10 for roads, lamps and life, and are still checked by tests.
- Emulated budget phone, boss stage, Medium, full city and city life: 53 fps, 5.1% slow frames.
- 94 unit tests, up from 88.

## 0.9.0 (milestone 9: Build mode) — 2026-11-08
- **Build mode in "My city":** 8 plots around the domed downtown. Tap a plot to open a panel, then build or upgrade with coins. Each tap is told apart from a drag, so panning still works.
  - On first visit, a short intro explains what the buildings do.
  - A yellow ring marks the selected plot; free plots show a "+".
- **Three buildings, three levels each.** Each type can be built once. They have light effects, capped in `public/data/buildings.json` and checked by content validation:

  | Building | Effect per level (1 / 2 / 3) | Price |
  | --- | --- | --- |
  | Power station | +5 / +10 / +15 shield at the start of every stage | 250 / 400 / 600 |
  | Water plant | Energy shield recharges 10 / 18 / 25% faster | 200 / 350 / 550 |
  | Homes | +5 / +10 / +15% coins on every win | 150 / 300 / 500 |

- **Models grow with each level** and pop up when built or upgraded:
  - Power station: one tower, then two, then solar panels.
  - Water plant: one tank, then two, then a water tower.
  - Homes: two houses, then four, then an apartment block.
  - The buildings also stand beside the dome during battles.
- **Coins:** every build or upgrade is a wallet event (`building_built:…`, `building_upgraded:…`). The homes bonus is credited as its own event (`city_bonus:<stage>`) and shown on the result screen.
- **Save:** the city is saved with the profile. Saves from 0.8.0 load with an empty city.
- **Analytics:**
  - New events: `building_built` and `building_upgraded`.
  - `stage_start` now records the city's effects, and `stage_win` records `cityBonusCoins`.
  - `npm run summarize` reports who built what, upgrades, and the coins homes added.
- English and Arabic text for everything new.
- Distant countryside houses keep a roof in their simple far-away model (they looked like brown boxes).
- Emulated budget phone, boss stage, Medium, full city: 54 fps, 3.8% slow frames.
- 88 unit tests, up from 77.

## 0.8.0 (milestone 8: camera and graphics quality) — 2026-11-08
Start of the updated spec (3D city-builder view). Gameplay is unchanged.
- **City view ("My city" on the main menu)** with a city-builder camera:
  - One finger drags the ground; mouse drag works too.
  - Two-finger pinch zooms, as does the mouse wheel.
  - Two-finger twist turns the view, limited to ±40°.
  - "Recenter" returns to the start view.
  - Limits keep the city in view. The camera glides between the title screen and the city view.
  - During stages (Defense mode) the camera stays locked on the base, so every touch still aims.
  - Build mode (milestone 9) will grow from this screen.
- **Graphics quality: Low / Medium / High** in Settings, saved with the profile. It applies instantly.
  - High adds real lighting and sun shadows, plus more trees and houses.
  - Low halves the countryside and drops bushes and most clouds.
  - First launch picks Low on weaker phones (4 cores or fewer, or 2 GB or less), otherwise Medium.
- **Level of detail:** countryside is built in chunks, each with a full and a simple model.
- **Fewer draw calls:** each threat and launcher model is merged per colour (2 to 5 draw calls instead of 7 to 12). Each cloud is one mesh. The busiest High frame dropped from 690 to 250 draw calls.
- **Performance budgets** documented in `docs/PERF_BUDGETS.md` and checked by unit tests for the static scene. `?debug` now shows draw calls, triangles, textures and quality.
- Emulated budget phone, boss stage: Low 54 fps, Medium 50 fps, High 38 fps.
- Fixed: changing quality while the game ran turned the city's walls black. The window texture is now created once and reused.
- Drone rotors no longer "spin": spinning a ring around its own axis was invisible and cost 4 extra draw calls per drone. Drones now wobble gently instead.
- 77 unit tests, up from 67.

## 0.7.0 (3D view) — 2026-11-08
- **The game is now drawn in 3D** with three.js: a low-poly city of colourful towers under a glass dome, with fields, houses, trees, hills and drifting clouds, seen from above at an angle. The title screen camera drifts slowly over the city.
- **New 3D models** (original, toy-like): rockets with fins and a flame, four-rotor drones with spinning rotors, a round banded heavy shell, the Big Carrier with wings, cockpit and lights, and launcher trucks whose barrels turn toward their shots.
- **Gameplay unchanged.** Rules, balance, stages, taps, drag-to-move, HUD, radar, Arabic, settings and analytics are exactly as in 0.6.0. The play area is a plane facing the camera, so every threat appears where it did in 2D.
- **Performance on the emulated budget phone, boss stage:** 55 fps with 2.8% slow frames, against 51 fps and 5.6% for the 2D build measured the same day. Getting there:
  - First 3D version: 21 fps.
  - Baked lighting and no MSAA: 37 fps.
  - three.js sharing Phaser's WebGL2 context (one canvas instead of two stacked): 55 fps.
- Requires WebGL2. JavaScript bundle 479 KB gzipped (was 337 KB).

## 0.6.0 (icon and cloud builds) — 2026-11-07
- **Placeholder app icon and splash screen**, replacing Capacitor's default logo.
  - Original art in the game's style: a shield dome over a cartoon city with sparkles, no text.
  - Drawn in code (`tools/make-icons.mjs`), then generated for every Android size (74 images, including adaptive icons) and iOS size (7 images) with `@capacitor/assets`.
  - Checked in the Android 15 emulator's app drawer.
- **`codemagic.yaml`:** cloud build workflows for **iOS → TestFlight** (no Mac needed) and an **Android test APK**. Not run yet: it needs your Git host and Apple accounts (README "Cloud builds").

## 0.6.0 (device testing) — 2026-11-07
Tested on an Android 15 emulator set up as a budget phone: 720×1600 screen, 2 CPU cores, 2 GB RAM.

### Fixed
- **System bars covered the game on Android 15.** The old full-screen theme flag is ignored there, so the app now uses immersive mode in `MainActivity`. A swipe from the edge shows the bars briefly.
- **Slow start-up:** game data files were fetched one after another; they are now fetched in parallel. The menu now appears in about 6 s on the emulated budget phone, down from about 10 s.
- **Frame stutter on phones:** profiling on the device showed that filling the city dome and blast circles as shapes every frame was the game's biggest CPU cost. They are now pre-drawn images that are only tinted and scaled.
  - Boss stage on the emulated phone (host GPU): average **50 → 59 fps**; slow frames (over 33 ms) **7% → 0.5%**; 99th-percentile frame **66.7 → 16.8 ms**.
  - The game's own work per frame went from 3.7 to 2.9 ms on average (95th percentile 10 → 6 ms).

### Added
- **Test builds:** `VITE_TEST_HOOKS=1 npm run android:apk` builds an APK with the debug hooks (`window.phaser`, `window.__stage`) for device QA. Normal builds don't contain them.

### Verified on the device
- install, launch, landscape lock and immersive full screen
- real touch input in the menus and in play
- the boss stage won by a scripted player at about 59 fps
- progress, coins, stars and analytics surviving a forced app kill
- Arabic right-to-left screens rendered by the device's WebView (Chrome 124)

## 0.6.0 (Android build) — 2026-11-07
- **First Android APK built:** `builds/sky-shield-0.6.0-debug.apk`.
  - Debug-signed, 4.8 MB, Android 7.0+ (SDK 24), targets SDK 36.
  - Sensor-landscape only; the app version is 0.6.0.
  - Verified with `aapt2` and `apksigner`.
  - **Not yet run on a device.**
- The build toolchain is installed per user, with no administrator rights:
  - Microsoft OpenJDK 21 (portable)
  - Android command-line tools (the new `android` CLI)
  - platform-tools, the Android 36 platform and build-tools 36.0.0
  - `JAVA_HOME` and `ANDROID_HOME` set for the user account
- `npm run android:apk` now calls Gradle through `tools/gradle.mjs`, which works on any OS and shell.
- The Android `versionName` now matches `package.json`.

## 0.6.0 — 2026-11-07 — Milestone 7: analytics export, assist mode, performance, phone builds

### Added
- **Play-data export:** Settings → Playtest → *Export play data*.
  - On the web it downloads a JSON file; on Android/iOS it opens the share sheet (Capacitor Filesystem + Share).
  - The file includes the app version and a random **anonymous player id**, so many testers' files can be merged.
- **`npm run summarize -- <folder>`** combines the testers' exports into a report.
  - It gives, per stage: win rate, average win time, shield left, quits, stuck players and assisted tries.
  - It also reports early drop-off in stages 1–3, defence/ability use, purchases and tutorial steps.
  - It writes `playtest-stages.csv` and `playtest-summary.json`. Duplicate and non-game files are handled.
- **Reset everything** (two taps) wipes progress, coins, settings and play data, and gives the device a new anonymous player id, ready for the next tester.
- **Leaving the app mid-stage** now logs `quit_during_stage` with `reason: app_hidden` and pauses the game. Menu quits are logged with `reason: menu`.
- **Easy assist** setting:
  - interceptor blasts ×1.35
  - threats ×0.8 speed
  - tap radius for launchers ×1.6 (the nearest launcher wins when two are in reach)
  - larger HUD buttons
  - Configured in `public/data/assist.json` and validated to only help. Logged as `easyAssist` on `stage_start`.
- **Capacitor 8 Android and iOS projects** (`android/`, `ios/`): landscape only, status bar hidden, plugins installed. Added npm scripts `cap:sync`, `android:open`, `android:apk` and `ios:open`.
- **`docs/TEST_GUIDE.md`:** how to prepare devices and players, run a session, what to observe, the interview, exporting and combining data, how to read the numbers, and the acceptance checklist.

### Performance
- Threat and interceptor sprites are pooled and reused instead of created and destroyed per threat: the whole boss stage now uses 23 threat sprites in total.
- The HUD writes to the DOM only when a value changes; reload bars move in 2% steps.
- The radar redraws at 30 fps.
- Spark particles are capped at 400.
- **Measured on the development PC** (boss stage, 3,542 frames, scripted player): 2.1 ms average CPU per frame, 3.3 ms at the 95th percentile, 5.3 ms at the 99th (budget 16.7 ms at 60 fps). **Not yet measured on a phone** (see Known Issues).

### Tests
- 67 tests. New:
  - playtest summary maths (win rate, drop-off, usage, CSV)
  - export format and anonymous id reset
  - an end-to-end run of the real `npm run summarize` command on sample files
  - assist validation and effects
  - assist measurably helping a beginner on the boss stage

## 0.5.0 — 2026-11-07 — Milestone 6: settings, audio, colour-blind mode, Arabic polish

### Added
- **Settings screen**, from the main menu and the in-stage pause menu. Everything is saved with the profile and applies immediately.
  - language (English / العربية)
  - music volume and sound-effects volume (sliders)
  - text size: Small / Medium / Large (90% / 100% / 120%)
  - colour-blind friendly colours
- **Audio service** (`IAudioService`, `src/services/AudioService.ts`).
  - All placeholder sound is synthesised with the Web Audio API: no audio files, no licences, almost no download size.
  - Sound effects are soft and friendly — launches, pops, sparkles, a soft thud on base hits, shield chime, slow-time sweep, wave chime, win/lose jingles, coin and button clicks — with no explosion sounds.
  - Repeated sounds are rate-limited, so a whole swarm doesn't turn into noise.
  - **Music:** a calm generative loop in the menu. In stages it builds with the number of threats on screen (faster tempo, busier melody, light percussion).
  - Sound starts on the first tap (browser rule), pauses when the app goes to the background, and stops completely at 0 volume.
  - `NullAudioService` is used in tests and on devices without Web Audio.
- **Colour-blind mode:**
  - Every threat, defence and ability has a `colorBlindColor` from the Okabe-Ito palette, and no two threats share a colour.
  - Threats get dark outlines.
  - Sprites, radar marks, entry arrows, range rings and HUD swatches all switch, even mid-stage.
  - Threats already had a different shape each on the radar, so colour is never the only cue.
- **Localisation:**
  - The browser/app title and the "rotate your device" message now come from the translation files.
  - The settings sliders follow the reading direction (they fill from the right in Arabic, as on native RTL phones).

### Changed
- **The launcher and ability buttons now stack in a column in the bottom corner** on the reading-start side (left in English, right in Arabic). In a row along the bottom they covered the launchers on the ground, especially with Large text, which made those launchers impossible to tap or drag.
- Phaser's own audio is disabled; our audio service handles all sound.

### Tests
- 58 tests. New checks:
  - every translation key written anywhere in the code exists in English and Arabic
  - `{placeholders}` match between the two languages
  - every Arabic string actually contains Arabic text
  - settings defaults, saving, volume clamping, and filling missing settings in older saves
  - colour-blind palette completeness and uniqueness
  - the audio service contract

### Fixed
- Settings opened from the pause menu had no backdrop, so the HUD showed through; it now has a dimmed background.

## 0.4.0 — 2026-11-07 — Milestone 5: economy, Workshop, upgrades

### Added
- **Workshop (store)**, reachable from the main menu, stage select and the result screen.
  - Buy a defence, or upgrade it level by level up to level 5, with coins.
  - Each card shows the owned level (5 pips), current → next stats, the price, and how many coins are still missing.
  - Cards for defences not yet owned say which stage hands them out for free.
  - The first visit shows a short intro saying upgrades are permanent and never required. It is logged as `tutorial_step_completed: workshop_intro`.
- **`Shop` module** (`src/core/Shop.ts`) holds the purchase rules.
  - Every purchase is a wallet debit with a clear source, e.g. `defense_upgraded:long_range_aa:2`.
  - A refused purchase (not enough coins, max level) changes nothing.
- **Economy data** in `public/data/economy.json`:
  - starting coins
  - starter defences (long-range level 1)
  - replay reward share (50%)
  - max level
  - Validation covers prices, starter defences and the replay share.
- **Defences are "earned in stages":** a stage that uses a defence you don't own gives it to you at level 1 (stage 2: short-range, stage 4: shield). Logged as `defense_bought` with `source: earned`.
- **Owned defences join every stage.** Any owned defence that a stage doesn't list stands at a free spot. Buying the shield early, for example, helps in stages 2–3, so buying has a real purpose.
- **Replays pay less:** winning an already-won stage pays 50% of the coins, and the result screen says so. Replaying easy stages is no longer the best way to earn.
- **Upgrade nudge:** after a win, an "Upgrade defences" button appears whenever something is affordable. This is how the game teaches upgrades (the build prompt's stage-4 topic).
- **Level badge** on HUD launcher buttons from level 2.
- **Drag to reposition** (from the build prompt's controls, missed in milestones 2–3).
  - Press a launcher and slide it left or right along the ground; arrows show while pressing.
  - A launcher can't fire for 0.25 s after moving, keeps a minimum gap from others, and never slides through them.
  - A stage can turn this off with `"allowReposition": false`.
  - The Energy Shield now switches on when you release a tap, so dragging it doesn't trigger it.
- **Analytics:** `defense_bought` and `defense_upgraded` with defence, level, price, source and balance after.

### Prices (placeholder)
| Defence | Buy | Lv2 | Lv3 | Lv4 | Lv5 |
| --- | --- | --- | --- | --- | --- |
| Short-range AA | 150 | 120 | 200 | 320 | 480 |
| Long-range AA | starter | 150 | 250 | 380 | 550 |
| Energy Shield | 200 | 220 | 300 | 420 | 580 |

### Tests
- 50 tests. New checks:
  - starter kit
  - buying, upgrading to max, refusing unaffordable purchases with no side effects
  - the wallet log staying valid across a save and reload
  - earning a defence for free
  - replay rewards
  - loadout building
  - repositioning (margins, gaps, no passing through, stage opt-out)
  - upgrades measurably helping a beginner on stage 4
  - workshop card contents
- Milestone 4 tests still require every stage to be winnable with **no upgrades** (no pay-to-win).

### Fixed
- A fast drag could slide a launcher straight through another one; it now stops at the first launcher in the way.

## 0.3.0 — 2026-11-07 — Milestone 4: five tutorial stages, stage select, results, stars

### Added
- **Five World 1 tutorial stages**, each teaching one idea:
  1. **First Watch:** aim and fire (long-range, rockets).
  2. **Two Launchers:** drone swarms and the short-range launcher; switching launchers.
  3. **Slow Time:** busy skies and the slow-time ability.
  4. **Heavy Shells:** armoured shells and the Energy Shield.
  5. **The Big Carrier:** first boss wave. A large, armoured carrier drops groups of 4 drones every 3.5 s while it flies. Defeating it gives a big spark burst and a screen flash.
- New optional threat field `launches` (`{threat, everySeconds, count}`) for bosses that release smaller threats. Validation rejects unknown threats and launch loops.
- **Stage select:**
  - Shows stage number, name and best stars, plus a total-star counter.
  - Stage N unlocks when stage N−1 is won; locked stages show a lock.
- **Result screen:**
  - **Next stage** after a win; Play again and Stages.
  - New **quick-finish bonus** coins when a stage is won within `parTimeSeconds`. Its size comes from `rewardCoins.speedBonus`.
- **Tutorial hints show only the first time.** Seen hints are saved with the profile.
- **Adaptive help:**
  - After 2 losses in a row on a stage, the next try opens with a stage-specific tip (`tip_key`) and **+20 shield**.
  - Help ends after a win. It is never an automatic win: tests check that an idle player still loses every stage with the bonus.
  - `stage_start`, `stage_win` and `stage_fail` record `assisted: true/false`.
- Leaving a stage or pressing Stages returns to stage select instead of the main menu.

### Balance (placeholder values, tuned against scripted players)
- Added a "beginner" test player (slow taps, poor aim, barely leads targets) next to the "good" one.
- Tests require:
  - Good players win every stage.
  - Beginners win at least 5 of 6 tries on every stage.
  - Stages 4 and 5 cost more shield than stages 1 and 2.
  - A good player who focuses the boss destroys it.
- Boss: 190 hp, armour 5. At first nobody could destroy it, so it always crashed into the city; now focused fire brings it down.

### Tests
- 35 tests, adding checks for:
  - one new idea per stage, and every threat, defence and ability taught by stage 5
  - idle players lose
  - winnability by both skill levels and a rising difficulty curve
  - the boss drops drones and can be destroyed
  - stage unlocking, best stars and total stars
  - adaptive help triggering and resetting
  - hints, progress, coins and language surviving save and reload

### Fixed
- After winning the last stage, the main button said "Try again"; it now says "Play again".

## 0.2.0 — 2026-11-07 — Milestone 3: all threats and defences, slow time, radar

### Added
- **Drone Swarm and Heavy Shell in play.**
  - Swarms arrive as a wobbling cluster.
  - Heavy Shells are slow and have **armour**: every hit loses 4 damage, minimum 1. A new optional `armor` field on threats controls this.
  - Tough threats show a damage bar and flash white when hit.
- **Short-range Anti-Air and Energy Shield in play.**
  - Switch launchers with the HUD buttons or by tapping a launcher; the selected launcher's range circle is shown.
  - Tap the Shield button to switch on the energy dome. It absorbs damage for a few seconds, then recharges.
- **Hold to fire:** keep a finger on the sky and the selected launcher keeps firing there each time it reloads.
- **Slow Time ability:** `public/data/abilities.json`, enabled per stage with `"abilities": ["slow_time"]`.
  - Threats move and arrive at 40% speed for 5 seconds; your launchers reload at full speed.
  - 25-second cooldown, a violet screen tint while active, and a pulsing button when ready.
- **Radar:** a minimap in the HUD showing the whole sky, including the area above the screen, where threats now appear first.
  - Each threat type has its own shape (triangle, dot, square), so colour is never the only cue.
  - Arrows below the HUD bar mark where threats will enter and grow as they get closer.
- **Short HUD labels** (`short_key`) so four buttons fit on a small phone in Arabic and English.
- **Test stage `dev_all`** with every threat, defence and the ability. Open it in dev with `?stage=dev_all`, and add `&debug` to show an FPS counter.
- **Analytics:** `ability_used` events, plus per-defence shot counts on `stage_win` and `stage_fail` (e.g. `used_short_range_aa: 30`) to see which defences players use.

### Changed (balance — placeholder values)
- Short-range AA: damage 6 → 3 and range 420 → 360. It kills drones in one hit but is weak against rockets and shells.
- Long-range AA: blast radius 42 → 34. Precise, but poor against groups.
- Drone: hp 4 → 3, damage 3 → 4.
- Spawn lanes start 260 units above the screen, so the radar shows threats before they arrive.

### Tests
- Added checks for:
  - shield absorb and recharge
  - slow time (slows threats, not reloads; cooldown)
  - swarm clustering
  - armour
- Balance matchups with a human-like player bot (imperfect aim, at most 4 taps a second):
  - short-range beats long-range against swarms
  - long-range beats short-range against rockets and shells
  - using every tool beats relying on one launcher
- A human-like player still wins stage 1.

### Fixed
- The coin and star symbols displayed as garbage text after a file-encoding slip.
- The result screen no longer shows "+0 coins".

## 0.1.0 — 2026-11-07 — Milestones 1 and 2

### Milestone 1: project setup
- Set up Vite + TypeScript + Phaser 3 with a strict type check and Vitest.
- Added the service interfaces `IAdsService`, `IPurchaseService`, `ICloudSaveService`, `ISaveService`, `IAnalyticsService` and `ILocalizationService`.
  - Save, analytics and localisation work locally.
  - Ads, purchases and cloud save are stubs.
- Added an append-only coin `Wallet`. Each event records id, type, amount, balance after, source and time. The log is checked when it loads, and a tampered log is rejected.
- Added a versioned player `Profile` that stores stars, wins/losses, owned defences, settings and the wallet log.
- Added a data-driven content loader with validation (unknown threats, defences, lanes or star rules are reported).
- Added English and Arabic translation files with full RTL layout. The Noto Sans and Noto Sans Arabic fonts are bundled (Latin and Arabic subsets only).
- Wrote data for all 3 threats and 3 defences (5 levels each) and for stage `w1_s1`.

### Milestone 2: first playable stage
- Stage 1 is playable:
  - Tap the sky to fire the long-range interceptor at that point. Blasts linger briefly, so timing is forgiving.
  - Fast Rockets arrive in 3 waves.
  - Each hit lowers the base shield; the stage ends in a win or a loss.
- Feedback:
  - interceptor trail and target marker
  - colourful spark bursts on interception
  - shield dome flash and screen shake on hits
  - "Out of range" and "Reloading" messages
  - warning markers for threats about to enter the screen
- HUD shows the shield bar, wave counter, pause button, and a defence button with its reload progress.
- Added the tutorial hint, pause menu (resume or leave), and result screen with stars, coins, retry and main menu.
- Coins from a win are credited through the wallet and saved.
- Analytics logged: `stage_start`, `stage_win`, `stage_fail`, `quit_during_stage`, `tutorial_step_completed`.
- On a phone held upright, the game asks the player to rotate to landscape.
