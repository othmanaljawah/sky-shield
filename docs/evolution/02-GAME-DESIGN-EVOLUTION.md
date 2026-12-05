# 2. Game Design Evolution Document

Everything here is a **proposal** until approved. It builds on what exists. Nothing is removed, and the 360° fire-control battle stays the centre of the game. The numbers are first drafts, to be measured with the economy simulation and then the playtest before they ship. Content guardrails stay: a fictional world, the player only defends, no casualties, no real brands or flags.

## 2.1 Identity

**Sky Shield: keep the lights on.** You run a small, living island city. Its buildings see further, supply your launchers and recover your shield. In battle you read the sky, choose your shots and protect every district. After a battle the city shows how well you did.

Two rules keep the game from becoming a generic city builder:
1. **Every building that isn't marked decorative changes a battle number the player can see** (seconds of warning, interceptors in stock, shield points).
2. **The city is never the place where time is spent waiting.** No build timers, no energy meters, no "come back in 4 hours".

## 2.2 Core loop

| Step (brief section 5) | Today | Engaging? | Proposal |
| --- | --- | --- | --- |
| 1. Develop the city | 4 buildings on 8 plots, small capped bonuses | Weak: effects barely matter (audit 1.3) | Fewer, stronger buildings with visible combat numbers (2.3) |
| 2. Upgrade defences | 5 levels per launcher in the Workshop | Weak: L1 → L3 hardly changes results | Upgrades unlock a *behaviour* at L3 and L5, not only bigger numbers (2.4.4) |
| 3. Manage resources and ammo | Free load + Arsenal stock | Weak: free load always enough | Workshop production; tighter loads in late stages (2.5) |
| 4. Detect threats | Lane arrows before waves; everything visible at 600 | Missing as a decision | Detection range from radar; unknown contacts (2.4.1) |
| 5. Prepare | Pads chosen in "My city" | Hidden away | **Briefing** screen before each stage: intel, pads and ammo in one place (2.8) |
| 6–7. Intercept and decide | Fire control, salvos, slow time | **Strong**, the identity | More threat types that ask different questions; a phased boss (2.4) |
| 8. Protect the city | Shield points | OK | District lights show what you protected (2.6) |
| 9. Rewards | Coins by stars, 50% on replay | Grindy | Optional **commendations** per stage (2.7) |
| 10. Repair, upgrade, expand | Spend coins | OK | City milestones reveal districts (2.7) |
| 11. Unlock harder stages and worlds | 5 stages, linear | Too short | World 1 polish first, then worlds (2.9) |

Target session: **5–8 minutes** (city 1–2 min, briefing 20 s, battle 60–90 s, debrief 30 s, one or two stages).

## 2.3 City systems

### 2.3.1 Buildings: what exists, what's proposed, what's merged

Only **coins** are used as a currency. Proposed new buildings use the existing plots (8, two locked until stages 2 and 4) and the existing capped-effect system (`core/City.ts`).

| Building | Status | Function | Cost (L1/L2/L3) | Consumes / produces | Depends on | Combat impact (shown in its info card) | Unlock | Visual growth |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Power station | exists | +shield | 250 / 400 / 600 | – | – | +5 / +10 / +15 shield points | start | taller stacks, more glow at night |
| Water plant | exists | shield recharge | 200 / 350 / 550 | – | – | +10 / 18 / 25 % recharge between waves | start | more tanks |
| Homes | exists | coin bonus | 150 / 300 / 500 | produces coins (+5/10/15 %) | – | none directly (economy) | start | more houses, lit windows |
| Arsenal | exists | stores bought ammo | 200 / 350 / 550 | stores 2 / 4 / 6 packs | – | interceptors beyond the free load | start | crates, loading bay |
| **Radar station** | **new, P1** | detection | 220 / 380 / 560 | – | – | Contacts detected at 680 / 760 / 840 instead of 600, **in a 180° half facing the side it stands on**. L3 also identifies contact types 2 s earlier. | after stage 2 | dish grows, beam sweeps at night |
| **Ammo workshop** | **new, P1** | makes ammo | 300 / 450 / 650 | produces 1 / 2 / 3 packs (player's choice) after each **won** stage, into the Arsenal | Arsenal L1 | stock without buying; makes the Arsenal matter | after stage 3 | conveyor, trucks at the gate |
| **Command centre** | **new, P2** | second ability | 400 / 600 | – | Power station L1 | unlocks **Overdrive** (all launchers reload 2× for 4 s, once per stage); L2 makes it twice | after stage 4 | antenna mast, flag of the fictional city |

**Merged or rejected from the brief's list** (to avoid buildings that do the same thing):
- *Repair station* → the water plant already recovers the shield.
- *Communications centre* → radar station L3 (identification).
- *Military supply centre* → ammo workshop.
- *Research centre* → no research currency in World 1 (see 2.5); revisit in Phase E.
- *Emergency services* → stay decorative (they already exist) but react during battles (2.6).
- *Power as a capacity* (each launcher draws power) → **P3 experiment only**. It adds a real trade-off but also bookkeeping that the young part of the audience may not enjoy; decide after the playtest.

### 2.3.2 Placement rules (fair and readable)

- **Radar:** covers the half of the sky on its side of the city (the plot's direction from the centre ±90°). One radar on each side covers everything. The build preview draws the covered half on the ground.
- **Launch pads** already matter (arcs, blind spots, the coverage overlay). No change.
- **Arsenal and workshop:** placement doesn't matter (said in the info card), so nobody is punished for a choice that looks important.
- **Terrain:** plots stay fixed. Free placement on terrain is out of scope (draw-call budgets and touch precision).

## 2.4 Advanced 360° defence

### 2.4.1 Detection and identification (P1)
- Threats are **contacts** on the radar ring once inside detection range: 600 by default, more with a radar station on that side.
- A contact is shown as *unknown* (grey blip) until it's within 450 units, or earlier with radar L3. Fire control works on unknown contacts, but the panel shows "type unknown", so the hit chance is an estimate.
- Why it matters: the long-range launcher already reaches 640–720, beyond today's 600 view. A radar turns that reach into extra seconds to decide, which is what fire control rewards.

### 2.4.2 New threats (ask different questions)

Speeds and health on today's scale (rocket: speed 95, health 14).

| Threat | Movement | Speed | Health | Danger | Detection | Weakness and counter | Reward / identity |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Glider** (P1) | slow zig-zag | 60 | 10 | 10 | normal | Swerves: far away its hit chance stays yellow or red, and close in it turns green. **Counter: wait for green.** | soft whistle; teaches timing |
| **Splitter** (P1) | straight, splits into 3 fast fragments (speed 120, health 3) at 380 units from the city | 70 | 20 | 3 × 6 | normal | **Counter: long range before the split.** Late, it costs 3 interceptors. | crackle at split; teaches range |
| **Shadow** (P2) | straight, low | 85 | 12 | 14 | only from 400 units, or full range with radar L2 on its side | **Counter: radar placement, or short range ready on that side** | muffled sound; teaches detection |
| **Decoy** (P2) | like a rocket | 95 | 1 | 0 | identified at 300 units, or 2 s earlier with radar L3 | **Counter: identify before firing.** Firing at it wastes ammo; it fizzles harmlessly. | hollow "ping"; teaches ammo discipline |
| Scout / fast / heavy / swarm | exist (drone, rocket, heavy shell) | – | – | – | – | unchanged | – |
| Disruptor (P3) | hovers at 500 units and jams one launcher's fire control (hit chance −20%) until shot | 40 | 30 | 0 | normal | **Counter: prioritise it.** | for World 2+ |

### 2.4.3 Boss with phases: the Hive Carrier (P1)

It replaces nothing: the carrier keeps its look and gains phases, announced with a callout and a colour change of its lights.

| Phase | Trigger | Behaviour | What it tests |
| --- | --- | --- | --- |
| 1. Launch | 100–60% health | Launches 4 drones every 3.5 s (as today) | Splitting fire between drones and the carrier |
| 2. Screen | 60% | Two escort drones circle it. While they live, its armour is +4 (interceptors hardly hurt it). It turns 45° to a new lane. | Reading the board; choosing targets |
| 3. Final run | 30% | Stops launching and speeds up 1.6×; a countdown to the city shows | A clean salvo decision under pressure |

### 2.4.4 Launchers: behaviours, not just numbers (P1–P2)
- **Upgrade milestones** (P1):
  - **Long range:** L3 shrinks the blind spot from 90 to 60; L5 widens the firing arc from 150° to 180°.
  - **Short range:** L3 makes salvos reload 1.3× instead of 1.6×; L5 adds a third interceptor option on stages that allow salvos.
  - **Shield:** L3 adds one emergency recharge per stage below 25%.
  - The Workshop shows these as named unlocks.
- **Point defence** (new class, P2): automatic, range 120, all round, fires at anything inside its range and uses ammo fast, with no fire control. The decisions are where to put it and when to switch it on, since it can drain the stock. It's the only automatic weapon, so the "never reduced to watching" rule holds.
- **Not added:** target-priority automation for the main launchers, or more launchers that behave like existing ones.

## 2.5 Economy and ammunition

**Keep:** coins as the only currency, the free load per stage, the Arsenal, stock kept between stages, and no mandatory purchases. Ammo is never sold for real money.

**Measured today** (audit 1.3): 1,430 coins for a perfect first pass; 8,720 to buy everything; the free load is never used up.

**Proposals (each measured with the simulation before shipping):**
1. **Commendations** (2.7) add about 1,000 one-time coins across World 1, so a thorough player earns about 2,400 without grinding.
2. **Free loads in stages 4–5 down by about 25%** (long range 36 → 28), only together with the ammo workshop. The careful player then needs about one pack in stage 4; the workshop supplies it after stage 3.
3. **A lost stage returns half of the Arsenal stock it used**, since today a loss spends it all. A child who loses twice shouldn't also lose their stock.
4. **Replays:** keep 50% coins, but a commendation is always paid in full the first time it's earned.

**Target progression curve (to verify with the simulation tool):**

| Point | Coins earned so far | What a typical player owns |
| --- | --- | --- |
| Early (after stage 2) | about 450 | short range granted; homes or power station L1 |
| Middle (after stage 4) | about 1,200 | radar L1, Arsenal L1, one launcher at L2–L3 |
| End of World 1 (with half the commendations) | about 2,000 | workshop L1, radar on one side, long range L3 (blind-spot unlock) |
| 100% World 1 | about 2,400 + replays | most of it; L5 everywhere still needs about 20 replays (a choice, not a requirement) |

**Monetisation** (owner's decision, not designed here): with children in the audience, the safest options are a premium price or cosmetic city items (building colours, vehicle liveries). Ads and loot boxes are not recommended. The `IPurchaseService` and `IAdsService` stubs exist.

## 2.6 Living city that reacts (P1–P2, no new draw calls)

- **Alert** (P1): when a battle starts, every traffic light turns red, vehicles pull up and stop, people walk indoors (fade out), and the siren plays (it exists). Afterwards everything resumes.
- **District lights** (P1): in the next city visit after a battle, districts light up by result. Three stars keeps every district lit; on a loss some districts stay dim until the next win. This shows what was protected, with no destruction and no casualties.
- **Emergency vehicles** (P3): the ambulance and fire engine drive a short loop after a battle. This needs route changes, so it comes later.
- **City milestones** (P2): the decorative districts appear one by one as the city's total building level grows (scaffolding first, then the finished district). This makes progress visible, and it lowers the scene cost early on.

## 2.7 Progression and replayability

- **Commendations** (P1): two or three optional goals per stage, each paid once (about 60–80 coins) and shown on the stage card. Examples:
  - "Win using 30 or fewer interceptors";
  - "Nothing reaches the city from the east";
  - "Win on Expert";
  - "Destroy the Hive Carrier in its screen phase";
  - "Fire at no decoys".

  They reuse data the battle already records (`shots`, `debrief`, `difficulty`).
- **Building and upgrade unlocks** with named behaviours (2.4.4), not only bigger numbers.
- **"Night watch"** (P2): an endless mode unlocked after World 1. Waves come from all 8 lanes using every threat seen so far; the score is waves survived. It's data-driven, so cheap, and it gives a reason to return.
- **Not proposed:** commander levels, daily log-in rewards, timers. These are numbers without decisions.

The player always sees, on the stage list and the result screen:
1. the next unlock;
2. its battle effect ("radar: +1.7 s warning on the west");
3. the commendations left.

## 2.8 UX and mobile

The UX audit (0.25.0) fixed accessibility. The remaining gaps are about the journey:

| Screen | Change | Priority |
| --- | --- | --- |
| **Briefing** (new; replaces the jump from stage list to battle) | One screen: the lanes this stage will use, known threat types, the pad layout (drag as in My city), ammo (free load + stock + workshop output), commendations. Start button. | P1 |
| Building info | Shows the battle effect in numbers and the next level's gain; radar shows its covered half. | P1 |
| Result | One "next step" card (the cheapest upgrade or building that would have fixed the top failure reason from `debrief`). | P1 |
| Stage list | Commendation icons; "new threat" tag. | P1 |
| Fire control | "Unknown contact" state; decoy and splitter icons; boss phase banner. | P1 with threats |
| Everything new | Arabic first (RTL), then English; portrait and landscape; 44 px touch targets; colour-blind colours for new threats. | rule |

## 2.9 World expansion (Phase E only, after World 1 is validated)

Each world adds **one environmental rule, one threat and one tool**, plus a new palette and island shape for the existing generators.

| World | Rule | New threat | New tool | Look |
| --- | --- | --- | --- | --- |
| 1 Green Valley (today) | – | glider, splitter (World 1 refresh) | radar, workshop | green island, harbour city |
| 2 Desert Frontier | Sandstorms cut detection by 25% on one side per wave (shown in the briefing) | shadow | command centre, Overdrive | dunes, low ochre buildings |
| 3 Frostlands | Long nights: wave lights are dim; icing slows reload in the cold half | decoy | point defence | snow, aurora (cheap sky gradient) |
| 4 Ember Zone | Ash clouds block a 45° arc that moves between waves | disruptor | second shield generator | dark rock, glowing vents (emissive only) |

**Gate for World 2:** the playtest shows that World 1 stages 4–5 are completed by at least 70% of players, sessions average at least 8 minutes, and at least 40% replay a won stage for a commendation.
