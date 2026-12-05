# 3. Feature Priority Matrix

| Priority | Meaning |
| --- | --- |
| **P0** | Critical: blocks a safe playtest or release, or protects existing players |
| **P1** | High value: makes decisions matter in World 1 and is cheap with the current architecture |
| **P2** | Medium value: deepens play once P1 is validated |
| **P3** | Future or optional |

| Cost | Meaning |
| --- | --- |
| **S** | ≤ 1 working session |
| **M** | 2–3 sessions |
| **L** | 4+ sessions |

These are Claude implementation sessions including tests and docs. Real-world tasks are in [05](05-RELEASE-READINESS-PLAN.md).

## P0: critical

| # | Feature | Player value | Cost | Depends on | Risk |
| --- | --- | --- | --- | --- | --- |
| P0-1 | **Safe saves:** migrate old save versions instead of resetting; keep the last good save as a backup; never overwrite an unreadable save | Nobody loses progress after an update | S | – | Low; must be tested with old save files |
| P0-2 | **Native storage:** Capacitor Preferences (or the Filesystem plugin, already installed) instead of WebView `localStorage`, with a one-time copy | Progress survives OS cache clearing | S–M | P0-1 | Medium: first launch after the update must copy correctly |
| P0-3 | **Economy simulation tool** (`npm run economy`): every stage × player type × level, with coins, stars and ammo, as in the audit | Every balance change is measured, not guessed | S | – | None |
| P0-4 | **Playtest build checklist:** analytics events for the new features, export tested, test-hooks off | Usable playtest data | S | – | Low |
| P0-5 | **Real-device pass** (owner) | Truth about performance | – | APK 0.26.0 (done) | Could force cuts on Low |

## P1: high value (World 1 depth)

| # | Feature | Player value | Cost | Depends on | Risk |
| --- | --- | --- | --- | --- | --- |
| P1-1 | **Detection range + unknown contacts** | Turns "see everything" into a decision; uses long range's reach | M | – | Must stay readable for children: test in the playtest |
| P1-2 | **Radar station** (half-sky coverage) | The first building that changes battles; a placement decision | M | P1-1 | 3D budget: the model must fit in the existing merged meshes |
| P1-3 | **Commendations** per stage | Replays with purpose; mastery beyond shield % | S–M | P0-3 | Low |
| P1-4 | **Hive Carrier phases** | A boss you remember | M | – | Balance: stage 5 may get too hard; the simulation gates it |
| P1-5 | **Glider and splitter threats** + World 1 stage refresh | Each asks a new question (timing, range) | M | P0-3 | Too many ideas in 5 stages: one new threat per stage at most |
| P1-6 | **Ammo workshop** + tighter late free loads + half refund on loss | Makes the Arsenal meaningful, with no paywall | M | P0-3 | Must keep "winnable without purchases": a test asserts it |
| P1-7 | **Upgrade milestones** (named behaviours at L3/L5) | Upgrades feel like new options | M | P0-3 | Stage 4–5 balance |
| P1-8 | **Briefing screen** | Preparation becomes a visible step; less menu hunting | M | P1-1 for intel | UX on small portrait screens |
| P1-9 | **City alert + district lights** | The city reacts; wins are visible | S | – | None (no new draw calls) |
| P1-10 | **Result "next step" card** and building cards with battle numbers | Players know what to do next | S | P1-2, P1-6 | Low |

## P2: medium value

| # | Feature | Player value | Cost | Depends on | Risk |
| --- | --- | --- | --- | --- | --- |
| P2-1 | Shadow and decoy threats | Detection and ammo discipline | M | P1-1, P1-2 | Decoys may feel unfair: identification must be clear |
| P2-2 | Command centre + Overdrive | A second tactical button | M | P1-6 | HUD space in portrait |
| P2-3 | Point defence launcher | Placement and stock trade-off | M | P1-6 | Must not play the game for you: limited range and ammo drain |
| P2-4 | Night watch endless mode | A reason to return after World 1 | M | P1-5, P2-1 | Long sessions: watch memory and heat (Phase A data) |
| P2-5 | City milestones reveal districts | Visible city growth | M | – | Rebuild cost on reveal; budgets |
| P2-6 | Server-free cloud backup (export/import file; later platform saves) | Device change without losing progress | M | P0-2 | Platform policies |

## P3: future or optional

| # | Feature | Why later |
| --- | --- | --- |
| P3-1 | Power as a capacity for launchers | Adds bookkeeping; test with the audience first |
| P3-2 | Emergency vehicle runs after battles | Needs route changes; low gameplay value |
| P3-3 | Disruptor threat, second shield | World 3–4 content |
| P3-4 | Worlds 2–4 | Only after the World 1 gate (02, 2.9) |
| P3-5 | Research currency and tech tree | Avoids a second currency until data says it's needed |
| P3-6 | Events, leaderboards, multiplayer | Need a server, reward validation and moderation; children's audience |
| P3-7 | Monetisation | Owner's decision; see 02, 2.5 |

## Not recommended

- Build timers, energy or stamina, daily log-in streaks: they create waiting, not decisions.
- Auto-targeting for the main launchers: it removes the identity.
- Building destruction or casualty effects: content guardrails. The city shows dim districts instead.
- An engine migration: no evidence it's needed (see [04](04-TECHNICAL-IMPLEMENTATION-PLAN.md)).
