# UX Audit Report: Sky Shield 0.24.0+

**Date:** 2026-11-13
**Build tested:** `feature/3d-view`, dev server (test hooks on) and the production build (`vite preview`).

> **Important.** The personas below are **simulated research personas**, not real people. The findings come from an expert walk-through: I drove the real game in a browser with mouse, keyboard and scripted steps, at several screen sizes. No human participant was involved, and no finding here should be read as real-world user research.
>
> The 30-player playtest (`docs/TEST_GUIDE.md`) is still the real test.

---

## A. Executive summary

**What the app is.** Sky Shield is an offline base-defence game for all ages.

**The main journeys tested:**
- first launch;
- choosing a stage;
- learning to fire;
- losing and watching the replay;
- settings;
- the workshop and the city;
- switching to Arabic;
- pausing and leaving;
- portrait and landscape.

**Overall.** The visual design is consistent, friendly and readable. Destructive actions are guarded: Reset needs a second tap and shows a warning.

**What was wrong.** The main problems were in **accessibility and first-time understanding**:

- The battle **could not be played with the keyboard**. There was no way to select a threat without pointing at a small moving 3D object.
- **Pop-ups did not take focus.** Keyboard and screen-reader users stayed on buttons behind the dialog.
- **Locked stages were silent.** Tapping them did nothing, they were removed from the keyboard order, and their text was faded.
- **A first-time loss said "Shots: 0 of 0 hit".** Its tip did not say how to fire.
- **The first-stage tip** was one 63-word paragraph of terms such as margin, interceptor and hit chance.
- **Settings on a phone** is 2,500 px tall, and its Back button scrolled away.

**What happened to them.** All 15 issues with a clear fix were fixed and retested in the browser (12 on 2026-11-13, the city list on 2026-12-03, the coin counter and the city and workshop tips on 2026-12-04).

**Still open:**
- no testing on real phones or on Safari and Firefox;
- no review by native Arabic speakers or by real screen-reader users.

**Decision: READY WITH MINOR IMPROVEMENTS for the closed playtest. NOT READY for public release** (see section H).

## B. Method and environment (only what was actually used)

**Browser.** The Chromium-based browser pane of the Claude desktop app, on Windows. **Not tested:** Edge, Firefox, Safari, real Android or iOS devices.

**Viewports**

| Viewport | Size | Notes |
| --- | --- | --- |
| Laptop | 1024 × 768 | |
| Portrait pane | 800 × 1065 | |
| Tablet | 768 × 1024 | |
| Mobile | 390 × 844 | |
| Small mobile | 360 × 800 | |

1920 × 1080 and 1366 × 768 could be set, but the pane cropped the screenshots. Only layout overflow was checked there, by script.

**Input.**
- Mouse clicks.
- Real key presses: Tab, Shift+Tab, Enter, Space, T and Esc.
- Scripted clicks for repeated checks.
- `window.phaser.step` to advance game time while the pane was hidden.

**Languages.** English and Arabic (RTL).

**Network.** Not applicable: the game is offline and loads only its own files.

**Not applicable:**
- accounts, login, sessions and permissions;
- forms with typed input;
- search, filters and API errors.

## C. Personas (simulated)

| # | Persona | Tech skill | Goal | Likely frustration | Environment simulated |
| --- | --- | --- | --- | --- | --- |
| P1 | Beginner, age 9 | Low | Have fun, win a stage | Long text, not knowing how to fire | Tablet 768×1024, touch |
| P2 | Grandparent, 68 | Low | Play with a grandchild | Small text, unclear why something is locked | Laptop 1024×768, mouse |
| P3 | Busy parent | Medium | Quick check before giving it to a child | Many taps to reach settings | Mobile 390×844 |
| P4 | Experienced gamer | High | Master stages, upgrades | Slow tutorials | Laptop, keyboard + mouse |
| P5 | First-time visitor | Medium | Understand the game in 1 minute | Jargon in the first tip | Laptop |
| P6 | Impatient player | Medium | Start immediately | Dense tip, silent locked stages | Mobile |
| P7 | Error-prone player | Low | Play without "breaking" anything | Losing progress by mistake | Mobile |
| P8 | Mobile-first teen | High | Play in portrait on a small phone | Long scrolling, lost Back button | Small mobile 360×800 |
| P9 | Keyboard / screen-reader user | Medium | Play and change settings without a mouse | Can't select threats, dialogs not announced | Laptop, keyboard only |
| P10 | Analytical player | High | Understand why shots failed | Vague result numbers | Laptop |
| P11 | Skeptical parent | Medium | Trust that nothing is bought or shared | Unclear Reset or Export | Laptop |
| P12 | Power user | High | Shortcuts, fast play | Missing hotkeys (pause, target) | Laptop, keyboard |
| P13 | Arabic-speaking player | Medium | Play fully in Arabic, RTL | Mixed direction, untranslated text | Mobile 390×844, Arabic |

## D. Scenarios and results

All results come from runs in this session.

**Legend**
- ✓ = completed.
- ✗ = failed or blocked before the fix.
- ✓* = completed after the fix and a retest.

| Scenario | Personas | Before | After | Evidence |
| --- | --- | --- | --- | --- |
| S1 First launch, find Play | P1, P5, P6 | ✓ (Play is the biggest button) | ✓ | Screenshot; a11y tree |
| S2 Open a locked stage | P1, P2, P6 | ✗ nothing happened, no reason shown | ✓* "Win stage 1 first" on the card; tapping shows "Two Launchers opens when you win stage 1." | Script: status text; screenshot |
| S3 Reach a locked stage by keyboard | P9 | ✗ `disabled`, skipped by Tab | ✓* Tab reaches it; label read | Real Tab presses; `activeElement` |
| S4 Understand the first tip | P1, P5, P6 | ✗ 63-word paragraph | ✓* 3 numbered steps + 1 line | Screenshot |
| S5 Fire at a threat with the mouse | P4, P5 | Could not be judged: my response time is too slow for moving targets. Rockets moved before my click landed | — | Screenshots |
| S6 Fire at a threat with the keyboard only | P9, P12 | ✗ no way to select a threat | ✓* T → target selected (panel shows margin), Space → 1 shot | Real key presses; `sim.shots` 0 → 1 |
| S7 Focus button then Fire | P1, P3 | ✗ Focus only moved the camera; "Tap a threat to aim at it" stayed | ✓* Focus selects the threat too; a keyboard press counts once, a mouse press once | Script: `targetId`, `usage.focus` +1 each |
| S8 Pause and resume | P9, P12 | Partly ✗ (mouse only; focus stayed behind the dialog) | ✓* Esc pauses, Esc resumes; the dialog takes focus; HUD inert | Real key presses; `paused`, `inert` |
| S9 Lose without firing, read the result | P1, P10 | ✗ "Shots: 0 of 0 hit"; the tip didn't say how to fire | ✓* "No interceptors were fired · 9 reached the city"; tip "Tap a threat, then Fire…" | Script after a full stage |
| S10 Watch the replay | P10 | ✓ map, timeline and reason clear | ✓ | Screenshot |
| S11 Change settings on a small phone and go back | P3, P8 | ✗ Back scrolled away (page 2,541 px tall) | ✓* Back stays at the top | Script: header top 0 after scroll; screenshot |
| S12 Reset everything | P7, P11 | ✓ two taps plus a warning that says what is deleted | ✓ | Screenshot |
| S13 Workshop with no coins | P2, P4 | ✓ "150 more coins needed" under each disabled button | ✓ | Screenshot |
| S14 My city, build a plot | P3, P4, P9 | ✓ with the mouse (plots marked +); ✗ keyboard (plots are in the 3D view) | ✓* Tab → list → Enter on Plot 1 → building cards → Enter previews (focus stays); pads likewise. Checked at 1024 px and at 360 px in Arabic | Real key presses; `activeElement`, `aria-pressed` |
| S15 Switch to Arabic, play in portrait | P13 | ✓ menu, stages, HUD, pause mirrored and translated | ✓ | Screenshots |
| S16 Layout at 360, 390, 768 and 1024 wide | P8 | ✓ no horizontal overflow on menu, settings, workshop, stages or city | ✓ | Script overflow check |
| S17 Loading screen | P2 | Minor: 3 lines spread over the whole screen height | ✓* one centred line | Screenshot; script |

**Measured counts (this session)**
- Scenarios run: 17.
- Before fixes: 10 completed fully, 6 failed or were blocked, 1 could not be judged.
- After fixes: 15 completed, 1 open (S14 keyboard), 1 not judged (S5).
- Keyboard-only path to a fired shot: menu Tab×3 + Enter, then tip Tab + Enter, then **T, Space**. That is 9 key presses.

## E. Issues register

| ID | Module | Description | User impact | Severity | Reproduce | Fix | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| UX-01 | Battle | No way to select a threat without pointing | Keyboard-only and motor-impaired players cannot play | High | Start a stage with keyboard only | **T** cycles threats by urgency and turns the view; Focus also selects | Retested ✓ |
| UX-02 | All pop-ups | Dialogs had no role or focus; the HUD stayed operable behind them | Screen readers silent; Tab lands behind the dialog | High | Pause, then check `activeElement` | `role=dialog`, `aria-modal`, labelled by the title; focus on the dialog; HUD `inert` | Retested ✓ |
| UX-03 | HUD | Fire, Focus, coverage and launcher buttons reacted only to pointer-down | Enter/Space on a focused HUD button did nothing | High | Tab to Focus, press Enter | Also handle keyboard clicks (`detail === 0`); mouse not doubled | Retested ✓ |
| UX-04 | Battle | No pause key | Keyboard players can't stop the game quickly | Medium | Press Esc | Esc / P toggle pause | Retested ✓ |
| UX-05 | Stage select | Locked stage: silent tap, skipped by Tab, faded (60 % opacity) text | Players think the game is stuck; low contrast | Medium | Tap stage 2 on a new profile | Visible "Win stage N first", status message on tap, `aria-disabled`, full-contrast text (≈7:1) | Retested ✓ |
| UX-06 | Result | "Shots: 0 of 0 hit"; the tip doesn't say how to fire | A first-timer who never fired doesn't learn how | Medium | Lose stage 1 without firing | "No interceptors were fired" plus a how-to-fire tip (EN/AR) | Retested ✓ |
| UX-07 | Stage 1 tip | 63 words, jargon, one paragraph | Children and impatient players skip it | Medium | First start of stage 1 | 3 numbered steps (EN/AR) | Retested ✓ |
| UX-08 | Settings | Back scrolls away on phones | Users must scroll 2,500 px back up | Medium | 360×800, scroll to the bottom | Sticky header | Retested ✓ |
| UX-09 | Focus style | Keyboard focus looked like the orange "selected" outline (or the browser default) | Hard to see where focus is | Low | Tab through settings | Dark ring with a white halo, distinct from selected | Retested ✓ |
| UX-10 | HUD | Shield progress bar had no value for screen readers | The shield level is not announced | Low | Inspect the bar | `aria-valuenow/min/max` | Retested ✓ |
| UX-11 | Menu | Language buttons didn't expose which is selected; emoji read aloud ("gear Settings") | Screen-reader noise and ambiguity | Low | Read the a11y tree | `aria-pressed`; emoji `aria-hidden` | Retested ✓ |
| UX-12 | Loading | Three loading texts spread across the screen height | Looks broken on start-up | Low | Reload | One centred line | Retested ✓ |
| UX-13 | My city | Plots and pads could only be used by pointing in the 3D view | Keyboard and screen-reader users couldn't build | Medium | Tab on the city screen | **☰ Choose from a list**: every plot (number, building and level, empty or locked with the stage to win) and every launch pad (direction, launchers on it). Picking one opens its usual panel with focus on the first card. Building cards are keyboard buttons for the preview, and focus stays on the card after the screen redraws (2026-12-03) | Retested ✓ |
| UX-14 | Battle | The 3D battle cannot be followed by a screen reader beyond callouts and the panel | Blind players can't play | Info | — | Inherent to a visual action game; callouts and subtitles help low-vision players | Accepted |
| UX-15 | Menu | The coin counter looks like a button (same pill style) | Some may tap it | Low | Main menu | Dark tag with square corners (buttons are white pills); 7.1:1 contrast; menu, workshop, city | Retested ✓ |
| UX-16 | Workshop / city tips | Other first-time tips are also long single paragraphs | Same as UX-07 | Low | First visit to My city | City tip: 2 numbered steps + one line; workshop tip: 2 short lines (EN/AR). Wording still for the native Arabic review | Retested ✓ |

## F. Before and after (major issues)

1. **Keyboard play (UX-01, -03, -04).**
   - *Before:* nothing selected a threat without a pointer, and HUD buttons ignored Enter.
   - *After:* T, Space and Esc make a full keyboard loop, and every HUD button responds to Enter.
   - *Verified:* real key presses moved `targetId` from null to 2, `shots` from 0 to 1, and `paused` from false to true to false.
2. **Dialogs (UX-02).**
   - *Before:* focus stayed on the 🎯 button behind the result dialog.
   - *After:* focus is on the dialog, `role=dialog`, and the HUD is inert.
   - *Verified:* on the stage tip, pause and result screens.
   - *Deliberate choice:* focus goes to the dialog, not a button. A player still pressing Space to fire at the moment a stage ends could otherwise press "Next" without seeing the result.
3. **Locked stages (UX-05).** *Verified:* screenshot (readable cards, note, status line) and keyboard Tab reaching them.
4. **First-loss message (UX-06).** *Verified:* a full stage run without firing; result text checked.

## G. Scorecard

These are **expert estimates** from this walk-through, not measured scores.

| Area | Before | After | Why |
| --- | --- | --- | --- |
| Navigation | 80 | 85 | Few levels, clear Back; locked stages now explained |
| Visual design | 85 | 86 | Consistent, friendly; locked cards now readable |
| Usability | 70 | 80 | Focus-then-Fire, clearer first tip and loss message |
| Accessibility | 45 | 76 | Keyboard play, dialogs and the city builder list fixed; not yet checked with real screen-reader users |
| Forms (settings) | 85 | 88 | Labelled groups and checkboxes; sticky Back |
| Workflows | 75 | 82 | Retry, replay and next are clear; pause by key |
| Mobile | 78 | 84 | No overflow at 360 px; Back always reachable |
| Error handling / feedback | 70 | 82 | Locked feedback, a loss that teaches |
| User confidence | 80 | 82 | Safe reset, clear coin needs |
| **Overall** | **72** | **82** | Simple average, rounded |

## H. Release gate

**Closed playtest: READY WITH MINOR IMPROVEMENTS.**
- No broken primary workflow.
- No data loss in normal use.
- Mobile layouts intact at 360–1024 px.

**Public release: NOT READY.** These must happen first:
1. **Real devices:** play on a real Android phone and an iPhone. Touch accuracy on moving threats (S5) could not be judged here.
2. **Other browsers:** Safari and Firefox (web build), and the Android WebView.
3. **Native Arabic review** of all texts, including the new ones in this pass.
4. **Screen-reader check** with real users of VoiceOver and TalkBack.
5. **The 30-player playtest:** confirm with real children and parents that the first stage is understood without help.

## I. Changes made (code and UI)

| File | Change |
| --- | --- |
| `src/scenes/StageScene.ts` | T targets the next threat; Esc/P pause and resume; Focus also selects; `resume()` helper |
| `src/ui/Hud.ts` | `onPress` helper (pointer-down plus keyboard click); shield bar ARIA values |
| `src/ui/UiRoot.ts` | Screens take focus; modals become dialogs; HUD inert under a modal |
| `src/ui/screens.ts` | Locked stage note and status, `aria-disabled`; "no shots" result line; language `aria-pressed`; emoji `aria-hidden` |
| `src/styles.css` | Loading line, numbered tip, readable locked cards, status line, sticky Settings header, focus ring |
| `public/i18n/en.json`, `ar.json` | New: `select.unlock_hint`, `select.unlock_short`, `result.no_orders`. Rewritten: `hint.w1_s1`, `fix.not_fired` |
| `README.md`, `CHANGELOG.md` | Keyboard controls; Unreleased notes |

## J. Regression results

- `tsc --noEmit`: clean.
- `vitest run`: 23 files, **186 / 186 passed**.
  - The first run, made while `vite build` ran alongside, had 5 time-outs in long simulation tests.
  - The rerun passed in full.
  - These tests are near the 5-second limit when the machine is busy.
- `npm run build`: succeeds.
- Browser retest: every "Retested ✓" row above, in this session.

## K. Remaining risks

- Touch play on moving targets (S5) and real-phone ergonomics are untested.
- The new Arabic sentences need a native review.
- Long simulation tests can time out on a busy machine. Consider a longer timeout for them.
