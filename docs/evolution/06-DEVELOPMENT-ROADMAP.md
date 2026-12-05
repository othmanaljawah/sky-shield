# 6. Development Roadmap

Rules for every milestone:
- small and reversible;
- one branch and pull request per milestone, after pull request #1 is merged;
- full test suite and build green;
- performance re-checked after any rendering change;
- CHANGELOG, KNOWN_ISSUES and ACCEPTANCE updated;
- exact results reported.

Durations are estimates. "Sessions" means Claude working sessions; calendar time depends on the owner's tasks.

## Phase A: Real-device validation (now, in parallel with M27)

| Milestone | Content | Owner | Duration | Acceptance |
| --- | --- | --- | --- | --- |
| A1 | Real Android phones, low-end and mid-range (R1) | Owner / test team | 1 week | PERF_BUDGETS real-device table filled in; any device-specific bug filed |
| A2 | Fixes from A1 (if needed: lower internal resolution or fewer countryside chunks on Low) | Claude | 1–2 sessions | Low ≥ 30 fps on the cheapest phone, or a documented default change |

## Phase B: Closed playtest

| Milestone | Content | Owner | Duration | Acceptance |
| --- | --- | --- | --- | --- |
| **M27 Safe saves** (P0-1, P0-2, P0-4): **done in 0.27.0** | Migrations, backup, native storage, `save_recovered` event | Claude | 2 sessions | Old and corrupt save tests; emulator update test; export works |
| **M28 Economy tool** (P0-3): **done in 0.27.0** | `npm run economy`; [baseline](../ECONOMY_BASELINE.md) committed | Claude | 1 session | Reproduces the audit table |
| B1 | 30-player playtest on 0.26.x + M27 (R4–R5) | Owner / test team | 2–3 weeks | 30 exports |
| B2 | Summary and recommendations (R6) | Claude | 1 session | Report from real files only |

## Phase C: Gameplay evolution (World 1 depth), adjusted by B2

The order puts the city–combat link first, then variety, then flow. Each milestone ships alone.

| Milestone | Content | Duration | Depends on | Acceptance |
| --- | --- | --- | --- | --- |
| **M29 Detection and radar** (P1-1, P1-2): **done in 0.28.0** as dusk stages + radar station (unknown contacts moved to the decoy milestone, where they matter) | Detection range, unknown contacts, radar station with half-sky coverage | 2–3 sessions | M28 | Unit tests; both scripted players still win all stages; budget tests pass; city and battle checked in the browser and on the emulator |
| **M30 Commendations and result card** (P1-3, P1-10): **done in 0.29.0** (780 coins of goals; next-step card) | 2–3 commendations per stage, paid once; next-step card | 1–2 sessions | M28 | Every commendation reachable by the careful player; economy report updated |
| **M31 Hive Carrier phases** (P1-4) | Three phases, callouts, banner | 2 sessions | – | Phase tests; stage 5 won by careful ≥ 18/20 and beginner ≥ 14/20 |
| **M32 Glider, splitter and World 1 refresh** (P1-5) | Two threats, stage data revised | 2 sessions | M28 | Each new threat appears in one stage first, with a hint; balance gates |
| **M33 Workshop and ammo plan** (P1-6, P1-7) | Ammo workshop, tighter late loads, loss refund, upgrade milestones | 2–3 sessions | M28, M30 | "Winnable without purchases" test; the economy curve within ±15% of the targets in 02, 2.5 |
| **M34 Briefing and living-city reactions** (P1-8, P1-9) | Briefing screen; alert; district lights | 2 sessions | M29 | No new draw calls; both layouts and both languages checked |
| C-check | Second small playtest (10 players) on M29–M34 | Owner | 2 weeks | Gate numbers in 02, 2.9 |

Then, if the data supports it, the P2 items (M35+): shadow and decoy, command centre, point defence, Night watch, city milestones, export/import backup.

## Phase D: Release preparation

| Milestone | Content | Owner | Duration |
| --- | --- | --- | --- |
| D1 | App id, keystore, iOS build, iPhone test (R7, R9–R11) | Owner, Claude applies | 2–4 weeks (accounts) |
| D2 | Arabic review, store texts, data safety, legal (R8, R12–R15) | Owner, native speaker, legal | 2–4 weeks, in parallel |
| D3 | Final art and sound (R17) | Artist, sound engineer | Depends on budget |
| D4 | Release test pass (R18), release candidate | Test team + Claude | 1 week |

## Phase E: Content expansion (only after the World 2 gate)

World 2 Desert Frontier (rule, threat and tool as in 02, 2.9) is about 5–8 sessions, plus art. It's followed by Worlds 3–4 and events. Multiplayer is only a feasibility note (server, moderation, children's audience).

## Dependency overview

```
Phase A (owner) ─────────────┐
M27 safe saves ── M28 tool ──┼── B1 playtest ── B2 report ──┬── M29 radar ── M34 briefing
                             │                              ├── M30 commendations ── M33 workshop
                             │                              ├── M31 boss phases
                             │                              └── M32 new threats
                             └── Phase D can start in parallel (accounts, legal, art)
```

## What needs the owner's approval before work starts

1. **Phase B first:** M27 and M28 (safe saves, economy tool) now. They change no gameplay.
2. Whether Phase C may start **before** the playtest results (faster) or only after (safer).
3. The building and threat list in 02 (or edits to it).
4. Monetisation direction (affects R14 and R16 only).
5. Merging pull request #1 into `main`, so the next milestones get small, reviewable pull requests.
