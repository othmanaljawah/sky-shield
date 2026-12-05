# Sky Shield — 30-Player Test Guide

**Goal of the test** (build prompt §1): find out whether the World 1 prototype is **fun, understandable and stable** on Android and iOS, before any larger budget is committed.

The game logs play data on the device itself; nothing is sent over the internet. After each session you export that data as a file and combine everyone's files into one report.

---

## 1. Before the sessions

| Item | Notes |
| --- | --- |
| Devices | Aim for a mix: at least 2 low-end Android phones (2–3 GB RAM), 1 mid-range iPhone, 1 tablet. Note each model. |
| Build | Install the same build on every device (Android APK / TestFlight, see README). Check the version in the exported file (`appVersion`). |
| Players | ~30 people. Include several children (with a parent present and consent), some who rarely play games, Arabic and English speakers, and at least one colour-blind player. |
| Consent | Parents/guardians consent for children. Play data has no names, only a random id; keep your notes anonymous too (use the player number). |
| Fresh start | Before each new player: **Settings → Playtest → Reset everything** (export the previous player's data first!). |
| Sound | Ask players to play with sound on unless they refuse. |

## 2. Running a session (about 20 minutes per player)

1. Hand over the device on the main menu. **Do not explain the game.** Say only: "Please play this game and think aloud."
2. Let them choose the language themselves.
3. Watch quietly and take notes (sheet below). Help **only** if they are stuck for more than about 60 seconds, and write down that you helped.
4. Stop after 15 minutes of play or when they finish stage 5.
5. Ask the short interview questions (§4).
6. **Export the data:** Settings ⚙️ → Playtest → **Export play data**.
   - On a phone this opens the share sheet. Send the file to the team inbox or save it to the shared drive.
   - Name it with the player number, e.g. `P07.json`.
7. **Reset everything** (tap twice) before the next player.

## 3. What to observe (note sheet)

For each player, record player number, age group, language, device and the following:

| Question | What to write down |
| --- | --- |
| Did they understand *tap to fire* without help? | Time until first deliberate shot; any confusion |
| Did they **read the fire-control panel** before firing? | Looked at the margin colour or hit chance? Waited for green? Or just tapped twice? |
| **Can they explain why a shot failed?** (ask after a miss or "Too late") | Their words. Pass = they name the reason (too late, low chance, out of range, blind spot, out of interceptors). Ask again after a lost stage: did the result screen's reasons, or **▶ Watch what happened**, help them say why? (`replay_watched` in the export) |
| Did they use **Fire ×2** (stages 4–5)? Did they notice the **interceptor counter** on the launcher buttons? | `used_salvo` in the export; note if they ran out (`out_of_ammo` in the fail reasons). |
| Did they build the **Arsenal** in "My city" and buy interceptors? Did they understand that bought ones are kept and used only after the free load? | `ammo_bought` in the export; their words. |
| Which **fire-control help** did they play with? | `difficulty` in the export (Assisted is the default; note if anyone changed it). |
| Did they discover **switching launchers** (stage 2)? | Tapped buttons? Tapped launchers? |
| Did they **move launchers to the side the arrows show** (stage 2 onward)? | Dragged a launcher to another pad? Looked at the radar before a wave? Lost track of where threats came from? |
| Did they **turn or zoom the view**, or use 🎯 and the coverage button? | Two-finger twist found without help? Used 🎯 when a threat was off screen? (`used_focus`, `used_coverage` in the export) |
| Did they **place launchers in "My city"**? | Tapped a launch pad? Kept a layout? (`defense_placed` in the export) |
| Did they use **Slow** and **Shield** on purpose? | When, and was it at a useful moment? |
| Was there any time they were **just watching**? | Stage and moment. The design goal is that this never happens. |
| Moments of fun / frustration | Smiles, "again!", sighs, giving up, rage-taps |
| Did they read the hint panels? | Read / skipped / asked what it says |
| Did they find and use the **Workshop**? | Bought or upgraded what? |
| Did they open **My city** and build? | Which building first, and why? Did they understand what it does (ask them)? Did panning, pinch zoom and tapping a plot work for them? Did they notice the see-through preview, and try another card to compare? Did they understand the padlock on a locked plot? |
| Workshop or city? | When they had coins, did they choose defences or buildings? |
| **Portrait or landscape?** | Which way did they hold the phone without being told? Did they turn it during a stage (the game pauses and asks them to turn back)? Was aiming easier one way? Note the device's screen size. |
| Did adaptive help appear ("Need a hand?") and did it help? | Stage, outcome |
| Text, Arabic and layout issues | Anything unclear, cut off, mirrored wrongly, or too small |
| Sound | Too loud, annoying, or pleasant? Did they turn it down? Did any sound feel scary (siren, bursts)? Did the voice callouts or subtitles help them find threats ("it said north-east")? Did children's parents prefer Soft? (`audioIntensity`, `callouts` in the export) |
| Stability | Crashes, freezes, slowdowns (note the stage and what was on screen) |
| Content concerns | Anything that felt scary, violent or inappropriate for children |

## 4. Interview (2–3 minutes)

1. In one sentence, what did you have to do in this game?
2. What was the most fun moment? The most annoying?
3. Was anything confusing?
4. Would you play it again tomorrow? (yes / maybe / no)
5. *(Parents)* Would you let your child play this? Why or why not?
6. Did you prefer holding the phone upright or sideways? Why?

## 5. Combining the results

Put all exported files in one folder, then on the development computer run:

```bash
npm run summarize -- path/to/folder
```

This prints a table and writes two files:

- **`playtest-stages.csv`**: one row per stage, for spreadsheets.

  | Column | Meaning |
  | --- | --- |
  | `players` | Players who started the stage |
  | `starts` | Attempts |
  | `wins`, `fails` | Results |
  | `quits` | Left mid-stage, through the menu or by leaving the app |
  | `winRate` | wins ÷ (wins + fails) |
  | `avgWinSeconds` | Average time per win |
  | `avgShieldOnWin` | Average shield left on a win |
  | `stuckPlayers` | Players who started the stage but never won it |
  | `assistedStarts` | Tries that received adaptive help |

- **`playtest-summary.json`**: the same table, plus:
  - **early drop-off:** how many players never won stages 1, 2 and 3
  - **defence and ability use**
  - **fire control:** why shots failed, summed over all stages (`failReasons`), and how many loss replays were watched, by how many players
  - **purchases**
  - **tutorial steps completed**

Exporting the same player twice is safe: duplicate events are ignored.

### Reading the numbers

These are suggested starting points; the Data Analyst and Game Designer should set the real targets (NTR-02).

| Signal | Healthy | Investigate |
| --- | --- | --- |
| Stage 1 win rate | above 80% | below 60% → aiming is too hard or unclear |
| Never won stage 1 / 2 / 3 | below 10% / 15% / 20% | higher → early churn; check notes for why |
| Average win time | close to the stage's design length (40–80 s) | far longer → stage drags |
| Assisted starts | a few | many → stage too hard for its position |
| Short-range or shield use | used by most players | almost unused → not understood, or not needed |
| `quits` with `reason: app_hidden` | rare | frequent → boredom, or interruptions (check notes) |

## 6. Acceptance checklist (build prompt §11)

Tick these from the session notes and the data:

- [ ] A new player finishes the 5 tutorial stages without outside help (count players who needed help).
- [ ] Controls feel direct and continuous; nobody was reduced to watching.
- [ ] The 3 threats and 3 defences feel different (interview + usage data).
- [ ] Coins earned, spent and upgraded (purchases in the summary).
- [ ] Progress survived closing and reopening the app (test once per device).
- [ ] Arabic and English both displayed correctly.
- [ ] Stable frame rate on the low-end Android and mid-range iPhone.
- [ ] Portrait vs landscape: compare win rates and players in `byOrientation` (`npm run summarize`) with the interview answers, then choose a layout (or keep both).
- [ ] No content concerns from parents.
