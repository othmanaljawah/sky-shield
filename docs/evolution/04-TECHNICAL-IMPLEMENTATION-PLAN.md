# 4. Technical Implementation Plan

## 4.1 Architecture decision

**Keep Phaser 3 + three.js (one shared WebGL2 context) + Capacitor.** Nothing in the proposals needs a new engine.
- The battle rules are pure TypeScript.
- The 3D cost is already budgeted.
- The only open performance question is real phones (Phase A).

An engine change would discard 26 releases of tested work for no measured gain. It's worth reconsidering only if Phase A shows Low quality below 30 fps on target phones *after* the cheap fixes in KNOWN_ISSUES #2 (fewer countryside chunks, a lower internal resolution).

**No new dependencies** are planned. Native storage uses `@capacitor/filesystem` (already installed) or `@capacitor/preferences` (one small official plugin). The plugin needs approval first.

## 4.2 Changes by module

| Feature | Data (`public/data`) | Rules (`src/core`) | Views (`render3d`, `ui`, `scenes`) | Tests |
| --- | --- | --- | --- | --- |
| P0-1 safe saves | – | `Profile.load`: `migrate(saved)` chain per version; reject → keep `bdp.profile.bad-<time>` and the backup; `persist()` writes `profile` then `profile.backup` | settings: "restore backup" | old-version fixtures; corrupt wallet keeps backup; never overwrites unreadable data |
| P0-2 native storage | – | new `NativeSaveService implements ISaveService`; one-time copy from `localStorage` | `main.ts` picks native on device | copy-once test with a fake storage |
| P0-3 economy tool | – | `tools/economy-sim.ts` (from the audit's measurement) | – | runs in CI with a small sample |
| P1-1 detection | `world1.json`: `detectRadius`, `identifyRadius` | `StageSim.isDetected(t)`, `isIdentified(t)`; `radarBoost(side)` from city effects; `fireControlView` handles unknown | radar ring blips, "unknown" panel state, i18n | unit: detection by angle and radius; scripted players still win |
| P1-2 radar station | `buildings.json`: `radar` with effect `detectRange` + `sector` | `City.cityEffects` adds sector effects (plot direction) | merged model in `CityView3D`; preview draws the covered half | effect caps; sector maths; budgets test |
| P1-3 commendations | `stages/*.json`: `commendations: [{ id, rule, coins }]` | `core/commendations.ts` (pure: rule → met from sim + debrief); `Profile.commendations` | stage card icons, result screen | each rule; paid once; replay pays in full the first time |
| P1-4 boss phases | `threats.json`: `phases: [{ atHealth, launches?, armorBonus?, escorts?, laneTurn?, speedScale? }]` | `StageSim` phase step per boss | phase banner, light colour, callout | phase triggers; escorts drop armour; final run speed |
| P1-5 glider, splitter | `threats.json` behaviours `zigzag`, `split` | movement and split in `StageSim`; `maneuver` feeds hit chance (exists) | threat models (merged, instanced like today) | behaviour tests; stage refresh still winnable (both players) |
| P1-6 workshop, loads, refund | `buildings.json` `ammoProduction`; stage `loadout` ammo overrides; `economy.json` `lossRefund` | `Arsenal.produce(won)`; `spendArsenalStock` refund on loss | building card, result line | production capped by Arsenal space; winnable without buying |
| P1-7 upgrade milestones | `defenses.json` per level: `minRange`, `arcDegrees`, `salvoReloadFactor`, `maxSalvo` | `stats(d)` reads level overrides (most already per level) | Workshop "unlocks" row | per-level stats |
| P1-8 briefing | – | `core/briefing.ts` (pure: lanes, threat types, ammo plan) | new screen in `ui/screens.ts`; `MenuScene` → briefing → Stage | briefing content per stage; i18n keys exist |
| P1-9 alert, district lights | – | – | `CityLife.setAlert(on)` (lights red, people hidden), `World3D` district light factor | no new draw calls (budget test) |

## 4.3 Data model and saves

- `PROFILE_VERSION` 1 → 2 introduces `commendations`, `workshopChoice`, `lastResult` (for district lights). The migration fills defaults; version 1 saves stay loadable forever.
- All new JSON fields are optional with defaults, so the existing stage files stay valid. `core/content.ts` validates the new fields (as for the existing ones).
- Every new player-visible string goes to `public/i18n/ar.json` and `en.json`; the i18n test already fails on missing keys.

## 4.4 Testing strategy

- **Unit tests** for every new rule in `src/core` (pure functions first).
- **Balance gates** (existing pattern, milestone 25): every stage won by careful and beginner scripted players at L1 with the free load alone. New: also *with* tighter loads plus workshop output. Commendations must be reachable by the careful player.
- **Budget tests:** static draw calls and triangles per quality level (exists); new buildings must fit.
- **Browser check** in the dev build for every visible change (city and battle, day and night, Arabic and English, both layouts).
- **Emulator check** after each milestone with rendering changes (scripts as in [PERF_BUDGETS.md](../PERF_BUDGETS.md)); **real phone** when available.

## 4.5 Performance implications

| Change | Draw calls | Triangles | CPU |
| --- | --- | --- | --- |
| Radar, workshop, command centre | 0 (merged into existing meshes) | about +400–800 each on Medium; Low uses simpler shapes | none |
| New threats | +1 per new threat model in battle (instanced) | small | movement maths only |
| Boss phases, detection | 0 | 0 | negligible |
| Alert, district lights | 0 | 0 | negligible |
| City milestones (hidden districts) | 0 or fewer | fewer early | rebuild on reveal (about 0.2 s, outside battle) |

**Budget pressure:** Low is at 40/40 static draw calls, so new buildings must be merged, never separate meshes. Medium has about 800 triangles left under 27k; the radar and workshop must come out of that, or replace district detail on Medium.

## 4.6 Security and persistence (release plan)

| Topic | Today | Plan | Honest limit |
| --- | --- | --- | --- |
| Local save reliability | `localStorage`; resets on version change | P0-1 migrations + backup; P0-2 native storage | A rooted device can still edit files |
| Save integrity | Wallet log verified (consistency) | Keep; add a checksum on the whole profile to detect corruption (not tampering) | Not tamper-proof; no secret on the device can make it so |
| Offline | Fully offline | Stays fully offline | – |
| Recovery | None | Backup slot; export/import file in Settings (P2-6); later Play Games Saved Games / iCloud key-value store | Platform saves need accounts and store setup |
| Reward validation | On device | Fine while single-player and with no real money | Leaderboards or events need a server (P3) |
| Purchase verification | Stubs only | If monetised: store receipts checked by a server or a receipt service; cosmetics only | Not designed until the owner decides |
