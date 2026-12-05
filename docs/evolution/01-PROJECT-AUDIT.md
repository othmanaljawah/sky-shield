# 1. Project Audit Report (baseline 0.26.0)

Audited on 2026-12-05 against the repository itself, not only the status report: branch `feature/3d-view` at `9b11e94`, pull request [#1](https://github.com/othmanaljawah/sky-shield/pull/1) open and mergeable, nothing merged into `main`. No code was changed for this audit.

## 1.1 Verified baseline

| Claim in the status report | Verified how | Result |
| --- | --- | --- |
| 203 automated tests pass, TypeScript clean, build succeeds | `npm test`, `npm run build` | **True** (203/203 in 25 files; 527 KB gzipped JS) |
| `npm audit --omit=dev` zero findings | earlier run in this session | **True**; 1 dev-only finding (`tar` in the Capacitor CLI, KNOWN_ISSUES #20) |
| Android debug APK built, emulator measured | built `builds/sky-shield-0.26.0-debug.apk` today and measured it | **True, emulator only.** Never on a real phone |
| iOS build | `codemagic.yaml` exists | **Never run** (needs accounts) |
| 360° defence, 8 lanes, 8 pads, arcs, radar ring, fire control, salvos, 3 difficulty levels | `public/data/world1.json`, `src/core/StageSim.ts`, `fireControl.ts`, `intercept.ts` | **True** |
| One boss | `threats.json` `carrier_boss` | **True, but it has no phases:** it is a slow, armoured threat that launches 4 drones every 3.5 s |
| Ammunition and Arsenal, stock kept between stages | `core/Arsenal.ts`, `Profile.ammoStock`, `economy.json` | **True** |
| Living city: vehicles, people, lights, landmarks | `render3d/CityLife.ts`, `Traffic.ts`, `Vehicles.ts`, `CityDistricts.ts` | **True, decorative only:** no game rule reads it |
| Save and restore | `services/LocalSaveService.ts`, `core/Profile.ts` | **True, with a release risk** (see 1.4) |
| Cloud save, purchases, ads | `services/interfaces.ts`, `services/stubs.ts` | **Interfaces and stubs only** |

## 1.2 Architecture as it is

```
public/data/*.json          all game numbers: stages, threats, defences, buildings, economy, fire control
        │  (validated by core/content.ts at start-up)
src/core/                   pure TypeScript rules, no rendering, unit-tested
  StageSim                  one battle: waves, threats, launchers, interceptors, shield, ammo, abilities
  intercept / fireControl   meeting point, margin colour, hit chance, salvo advice
  Profile / Wallet          save data; wallet is an append-only, verified event log
  City / Arsenal / Shop     buildings and their capped effects, ammo packs, upgrades
  debrief / audioMix        failure reasons and replay; pure audio rules
src/scenes/                 Phaser scenes: Boot → Menu (city, stage list, workshop) → Stage (battle)
src/render3d/               three.js drawn into Phaser's WebGL2 context (one canvas)
  World3D                   camera, quality presets, day/night, scenery rebuilds
  CityView3D / StageView3D  build mode and the battle view
  CityDistricts / CityLife  decorative districts, traffic, people
src/ui/                     DOM overlay (RTL aware): HUD, screens, dialogs, replay
src/services/               save, analytics (local, exportable), audio, haptics, localisation, stubs
```

**Strengths worth protecting**
- **Rules are data plus pure code.** New threats, stages and buildings are mostly JSON. The battle simulation runs headless, so balance can be measured by scripted players (used below).
- **One shared WebGL context** with documented draw-call and triangle budgets per quality level, enforced by tests.
- **Fire control is the identity.** Reading a meeting point and a hit chance, then choosing one or two interceptors, is unusual in the genre and works on a phone.
- **Accessibility and RTL** are built in (keyboard play, colour-blind palette, subtitles, Arabic layout).

## 1.3 Gameplay measured with scripted players

Each of the 5 stages was played 20 times by each of the two existing scripted players (`tests/helpers.ts`: *careful* reads the margins and uses salvos; *beginner* is slower, ignores margins and is sometimes distracted), with launchers at level 1 and at level 3. Standard difficulty, no city buildings, no Arsenal stock.

| Stage | Threats | Wins /20 (careful · beginner, L1) | Avg stars (careful · beginner, L1) | Avg length | Coins, first win | Interceptors used / free load (L1) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 14 rockets, 1 lane | 20 · 20 | 2.95 · 2.95 | 40 s | 205 | long 16 / 36 |
| 2 | 32, 3 lanes | 20 · 20 | 2.95 · 2.45 | 40 s | 224–239 | long 15 / 36, short 24 / 120 |
| 3 | 54, 5 lanes | 20 · 20 | 2.95 · 2.60 | 38 s | 248–259 | long 18 / 36, short 30–34 / 120 |
| 4 | 40 incl. 4 heavy | 20 · 17 | 2.80 · 1.71 | 55 s | 268–312 | long 28–34 / 36, short 80–88 / 120 |
| 5 (boss) | 32 incl. carrier | 20 · 19 | 2.35 · 1.89 | 53 s | 345–368 | long 23–26 / 36, short 52–68 / 120 |

Upgrading every launcher from level 1 to level 3 changed almost nothing: stars rose by 0.05–0.55, and stage 4 got slightly *worse* for the careful player (2.80 → 2.55; random spread).

**Economy totals (from the data files):**
- First-time rewards for all 5 stages with 3 stars and the speed bonus: **1,430 coins**.
- Everything there is to buy: second and third launcher **350**, all upgrades to level 5 **3,970**, all 4 buildings to level 3 **4,400**. Total **8,720**, plus ammo packs (40 or 30 coins each).
- Replays pay 50%, so buying everything takes roughly 50 replays of 40–55 s stages.

**Caveat.** Scripted players react instantly and never misread the screen. Real children will lose more (KNOWN_ISSUES #8). These numbers show the *shape* of the design, not the difficulty a person feels. The closed playtest must confirm them.

## 1.4 Technical risks

| # | Risk | Evidence | Severity |
| --- | --- | --- | --- |
| T1 | **A save can be wiped silently.** `Profile.load` starts a fresh profile when the save's `version` differs from `PROFILE_VERSION` (1) or the wallet log fails verification. The next `persist()` overwrites the old data, and no backup is kept. The first schema change after release would reset every player. | `src/core/Profile.ts` lines 143–156 | **High** (release blocker) |
| T2 | Saves live in WebView `localStorage`, which the OS can clear under storage pressure and which Android writes lazily (KNOWN_ISSUES #29). | `services/LocalSaveService.ts` | High for release |
| T3 | No real-device performance data; the emulator uses the PC's GPU. In 0.26.0 the boss stage measured 49–50 fps with the host 55% busy (58 fps in 0.24.0 on a quiet host). | `docs/PERF_BUDGETS.md` | High until Phase A |
| T4 | Placeholder app id `com.example.skyshield`. It cannot change after the first store upload. | `capacitor.config.ts` | Release blocker |
| T5 | Static budgets are nearly full: Low at 40/40 draw calls, High at 59/60, Medium at 26.2k/27k triangles. Any new 3D content must replace something. | `render3d/budgets.ts` | Medium: constrains the design |
| T6 | Rewards and stock are computed on the device. Fine for single-player; any leaderboard, real-money purchase or competitive event would need server checks. | `Wallet` verifies consistency, not honesty | Low now; High if monetised |
| T7 | Pull request #1 is very large (0.7 → 0.26) and its title still says 0.25.0. Review is hard, and the branch keeps growing. | GitHub | Medium (process) |
| T8 | The audience is all ages and children are named in the docs. Store "Families" rules limit ads, analytics and purchases. | KNOWN_ISSUES, TEST_GUIDE | Decision needed before monetisation |

## 1.5 Gameplay weaknesses

Ordered by how much they hurt "worth returning to":

1. **Decisions between battles barely matter.** Upgrades from level 1 to 3 hardly change outcomes. City buildings give capped bonuses that the scripted players don't need (KNOWN_ISSUES #25). The city is beautiful but decorative.
2. **Ammunition is rarely a constraint.** The free load covered every stage in all 80 games of each player type; only stage 4's long-range load came close (34/36). So the Arsenal, built for 0.25.0, has almost nothing to do in World 1.
3. **Very short campaign:** about 4 minutes of battle in total. After the first pass, the only reason to replay is coins at 50%, which reads as grind.
4. **Little threat variety:** 4 threat types, 3 of them basic. There is no detection decision: every threat is visible from 600 units, and the long-range launcher reaches 640–720. The boss has no phases.
5. **Two-level difficulty curve:** stages 1–3 are nearly free 3-star wins; stage 4 is the first real test. Stars come only from shield left, so there is one kind of mastery.
6. **The city doesn't react to battles.** No alert state, and nothing visible changes after a win or a loss.

## 1.6 Opportunities (what's cheap because of the architecture)

- **Detection as a mechanic:** `StageSim.isVisible` is one distance check, and long range already outranges it. A radar building that raises detection range gives the city a real combat role with little code.
- **Data-driven variety:** new threat behaviours (zig-zag, splitter, late-detected) and boss phases fit the existing `behavior` and `launches` fields with small simulation additions.
- **Optional objectives per stage** (fewer interceptors, no damage, Expert) reuse existing stats (`sim.shots`, `shieldFraction`, `difficulty`). They give replays a purpose without more content.
- **A living city that reacts:** traffic lights and people already exist. An "alert" phase (all red, people indoors) and lights by district after a battle are a few dozen lines with no new draw calls.
- **Headless balancing:** the economy simulation used here can become a tool, so every price change is measured before it ships (rule 9 of the brief).
