# 3D Performance Budgets

Targets from the build prompt: **stable 30 fps on low-end Android, 60 fps on mid-range**. The game has three graphics levels (Settings → Graphics). On first launch it picks one automatically: **Low** on phones reporting 4 CPU cores or fewer, or 2 GB of memory or less; otherwise **Medium**. High is never chosen automatically.

## What each level changes

| | Low | Medium | High |
| --- | --- | --- | --- |
| Countryside trees and houses | 50% | 100% | 135% |
| Bushes along the road | off | on | on |
| Clouds | 3 | 7 | 9 |
| Simple-model (LOD) distance for countryside chunks | 1,700 | 2,600 | 3,800 |
| Lighting on static scenery | baked into vertex colours (unlit) | baked | real lights |
| Sun shadows | off | off | on (2048² shadow map) |

## How the scene stays cheap

- **Static scenery is merged.** The city, fields, hills and countryside are combined into a few meshes, with one colour per vertex, so they share a handful of materials.
- **Level of detail.** The countryside is split into 1,000-unit chunks. Each chunk has a full model (trees with trunks, houses with roofs, bushes) and a simple one (single cone or box). The simple one is drawn past the LOD distance.
- **Moving models are merged per colour.** Each threat or launcher is 2 to 5 draw calls instead of 7 to 12 separate parts. This took the busiest High-quality frame from 690 to 250 draw calls.
- **Textures:** one 64×64 window texture for the 3D world, plus Phaser's small 2D effect textures. No texture atlas is needed yet.
- **One WebGL2 context** is shared by Phaser and three.js, and there is no MSAA.

## Budgets

These are defined in `src/render3d/budgets.ts`. The static-scene numbers are checked by unit tests (`tests/milestone8.test.ts`). The frame numbers are measured with `?debug`, which shows draw calls and triangles live.

| Level | Static triangles | Static draw calls | Frame draw calls (busiest) | Frame triangles (busiest) | Textures |
| --- | --- | --- | --- | --- | --- |
| Low | ≤ 15,000 (now 14.9k) | ≤ 40 (now 40) | ≤ 160 (measured 121 before city life) | ≤ 60,000 (measured 45k) | ≤ 3 |
| Medium | ≤ 27,000 (now 26.2k; 25,000 before 0.26.0) | ≤ 55 (now 55) | ≤ 170 (measured 124 before city life) | ≤ 70,000 (measured 48k) | ≤ 3 |
| High | ≤ 30,000 (now 29.3k) | ≤ 60 (now 59) | ≤ 340 (measured 250 before city life, includes shadow pass) | ≤ 140,000 (measured 98k) | ≤ 3 |

"Busiest" means the boss stage (`w1_s5`) at about 30 threats on screen.

## Living city (0.26.0)

**Traffic.** Twelve vehicle types (`src/render3d/Vehicles.ts`), each one merged model drawn with one shared material: per-car paint only where the model allows it, and head-, tail- and roof lights that glow at night through a small shader addition (no extra textures). Each type is one instanced draw call for all its vehicles, so the quality levels choose how many types they show: Low 3 types plus the bus, Medium 9 plus the bus, High 11 plus the bus. Traffic lights add 2 draw calls (poles and lamps, instanced). The old car (4 meshes) and bus (2 meshes) are gone, so Low is unchanged at 40 and Medium and High grew by 7 and 9. The rules (`src/render3d/Traffic.ts`: lanes through corners, spacing, merges, red lights) cost about 0.1 ms per frame on the development laptop with all 23 High vehicles.

**Buildings.** The stadium, police station, hotel, entertainment centre and the district street lamps join the existing merged meshes. Shop signs, marquees and floodlights are one self-lit mesh on Medium and High (one draw call); on Low they join the roofs. The street lamps' heads changed from spheres (80 triangles) to six-sided lanterns (24), which paid for the new buildings on Low and High. Medium needed about 1,200 triangles more than its old 25,000 budget, so its static budget is now 27,000; its busiest measured frames (42–51k triangles) stay far inside the 70,000 frame budget.

**Emulator check (0.26.0).** Same emulated budget phone and host GPU, test-hooks build, Medium, landscape. The host PC was about 55% busy with other apps throughout, so the absolute numbers are lower than the 0.24.0 pass; the comparison within one session is what counts.

| View | Frame rate | Busiest frame |
| --- | --- | --- |
| City view, home distance, day | 60 fps (0% slow frames) | 83 draw calls, 32k triangles |
| City view, close to the traffic, day | 60 fps (0%) | 82 calls, 32k triangles |
| City view, close, night | 59 fps (1.7%) | 82 calls, 32k triangles |
| Boss stage, first 25 s, living city on / off (fresh emulator) | 50 / 50 fps, then 49 / 42 fps | 102–104 calls and 35k triangles on; 87–89 calls and 27k off |

- **The living city costs no measurable frame rate in battle.** Hiding it and skipping its update did not make the boss stage faster in two sessions (also 35 / 35, 29 / 26, 27 / 25 fps late in a long, slowed-down session).
- **Traffic and people update:** 0.14–0.5 ms per frame on the emulator (16 vehicles on Medium).
- **JavaScript heap:** 25–31 MB, as before. Start-up to the menu 11–12 s on a busy host.
- Still to do on a real phone (#2).

## City look (0.25.0)

The redesign changed colours and one texture rather than adding meshes. The facade texture is 128 px (two window bays by two floors) instead of 64 px, with a matching night map, so the texture count is unchanged. Lane dashes moved into the merged ground mesh, which removed the front road's separate centre-line mesh (one draw call fewer on every level). Tower plinths, parapets and rooftop plant added about 1,100 triangles on Medium; plinths are left out on Low to stay under 15,000. Medium now has about 400 triangles of headroom, so the next scenery addition there must replace something. The Arsenal's model (city view only, like the other player buildings) is a few merged parts per colour.

## Build mode (0.9.0)

The plots add 2 draw calls (all pads merged). Each building adds 2 to 6, merged per colour. The "+" markers (2 each) and the selection ring are drawn only in the city view. With a full city, the city view draws about 36 calls and 11k triangles on Medium. The battle view stays inside the frame budgets.

## City life (0.10.0)

Cars and citizens are instanced: 6 draw calls for all of them, whatever their number (Low 6 cars and 12 people, Medium 10 and 24, High 14 and 36). Roads and street lamps add 5 more. The static draw-call budgets rose by 10 to cover this. Day and night only change colours and light strengths: no extra draw calls and no new shaders. The one exception is the window glow, an emissive map created at start-up.

## 360° battle view (0.13.0)

The defence camera now looks down on the whole round map, so more countryside is in view (trees and houses were spread to the south of the city too). The 8 launch pads and the round square are one merged mesh. Low is now exactly at its static draw-call budget (40); anything added to Low must replace something. In the browser on Medium, the boss stage drew about 55–65 calls and 17–23k triangles with 13 threats in the air. The emulator measurements below are from 0.12.0; they are repeated in milestone 18.

## Districts (0.16.0)

The districts add about 3,000 triangles (Medium) and **no draw calls**. Their walls join the downtown wall mesh (windows that glow at night), and their roofs, signs, parked vehicles and trees join the roof mesh. Streets, sidewalks and lawns are one ground mesh. Static draw calls actually fell by 2 because the countryside no longer fills the district area. Buses add 2 draw calls (instanced). Low stays inside 15,000 static triangles by drawing district trees as single cones. In the browser on Medium, the busiest stage-4 frame drew 71 calls and 29k triangles. The static numbers in the table above are without the Build mode plots; with them, add 2 calls and about 200 triangles.

## Island and motion (0.17.0)

The island replaces the old flat field in the same single ground mesh. On Medium and High three small extras add a draw call each: birds and flags (instanced) and the coast ripple ring. Low leaves them out and spends its last draw call on the countryside chunks, which now cover the whole island. The tilt-shift edge blur (`backdrop-filter`) is drawn on High only and never in battle; the vignette is a plain CSS gradient. In the browser on Medium, the city view drew 74 calls and 23k triangles. Each long-range launcher's radar dish adds 3 draw calls in battle.

## Device pass (0.24.0): fire control and the audio system

Same emulated budget phone and host GPU, after a fresh emulator start and a minute's cool-down, boss stage on Medium, scripted player that reads the fire-control numbers (salvos on tough targets), sound on (Web Audio running, Soft intensity):

| Layout | Medium | Slow frames (> 33 ms) | Game work per frame (median) |
| --- | --- | --- | --- |
| Landscape | 58 fps | 0.8% | 2.7 ms |
| Portrait | 59 fps | 0.8% | 2.6 ms |

- **Busiest frame:** 120–127 draw calls and 42–48k triangles on Medium (Low about 116–120 calls and 38–41k; High about 220–235 calls and 85–94k). All inside the budgets.
- **Start-up:** 4.4–5.2 s to the menu on a settled emulator (14.5 s on the first launch after boot while the emulator was still busy).
- **Memory:** 114 MB total PSS; JavaScript heap 25–35 MB.
- **Sound costs nothing measurable:** the boss stage with Web Audio running and with it suspended, alternating in one session: 59 / 59 / 59 / 49 fps (the 49 was with sound *off*).
- **Play-through of all 5 stages** (scripted player, every stage won, no page errors):
  - portrait, English: 41–59 fps;
  - landscape, Arabic: 43–59 fps.
  The boss stage is the slowest in both.

**Leak found and fixed.** Every stage left about 60 GPU geometries behind: the merged threat and launcher models and the blast materials were removed from the scene but never freed. Over a session the emulator slowed from 25 to 10 fps across four boss-stage starts. `disposeModel` (StageView3D) now frees them, and the city's launcher models too. After the fix the count stays flat (74 → 85 once, then 85 over four more stages) and the frame rate no longer falls stage by stage. Changing the graphics level does not leak (61 / 65 / 76 geometries for Low / Medium / High every time).

**Still noisy:** in a long session (30+ minutes of back-to-back runs) the emulator slowed down again, while the game's memory and object counts stayed flat. The game's own work per frame also rose (2.2 → 5 ms), which points at the emulator or the laptop (the CPU throttling or the host busy), not the game. Measure after a fresh start, as in the recipe below; a real phone is still needed (#1, #2).

## Device pass (0.18.0): the 360° city

Emulated budget phone (Android 15, 2 cores, 2 GB, 720×1600), host GPU (Intel Iris Xe). Fresh emulator start, nothing else running on the host, boss stage (`w1_s5`), 360° scripted player, full city and Build mode buildings:

| Layout | Low | Medium | High |
| --- | --- | --- | --- |
| Landscape | 59 fps (0.4% slow frames) | 59 fps (0.1%) | 54 fps (2.1%) |
| Portrait | 48 fps (6.8%) | 50 fps (7.4%) | 40 fps (18.5%) |

- **Busiest frame:** about 116–130 draw calls and 39–51k triangles on Low and Medium; about 230–250 calls and 90–100k triangles on High (the sun-shadow pass doubles the calls). All inside the frame budgets.
- **Game work per frame:** 2.1–3.7 ms (median).
- **Start-up:** 5.7 s to the menu (9.2 s on the first launch after boot). Rebuilding all scenery for a quality change takes about 0.2 s on the device.

**How to measure without fooling yourself.** The same build measured anywhere from 3 to 59 fps in this pass:
- **Software rendering:** once the emulator started with SwiftShader (check `WEBGL_debug_renderer_info`). The result was 3–13 fps.
- **Long sessions:** after about an hour of runs it slowed to 11–24 fps, while the game's own work stayed at 2–3 ms.
- **Host load:** a Vite dev server left running used 1.5 of the laptop's 4 cores.
- **Recipe:** restart the emulator with `-gpu host`, stop dev servers and builds, wait for boot to settle, check the renderer, then measure.
- **A/B under the same conditions:** in one noisy period 0.12.0 measured 29 fps and 0.18.0 24 fps on Medium. So the new city costs something, but far less than the noise.

## Measured frame rate

Boss stage played by the scripted player on the emulated budget phone (Android 15, 2 cores, 2 GB, 720×1600, host GPU), 2026-11-08:

| Level | Average fps | Frames slower than 33 ms |
| --- | --- | --- |
| Low | 54 | 3.5% |
| Medium | 50 | 5.3% |
| High | 38 | 11% |
| Medium, full city (0.9.0) | 54 | 3.8% |
| Medium, full city + city life (0.10.0) | 53 | 5.1% |
| Medium, portrait, full city + city life (0.11.0) | 55 | 2.5% |

### Device pass (0.12.0)

Same emulator, boss stage, scripted player, full city and city life, after an emulator restart:

| Layout | Low | Medium | High |
| --- | --- | --- | --- |
| Landscape | 43 fps (12% slow frames) | 39 fps (15%) | 45 fps (8%) |
| Portrait | 30 fps (26%) | 34 fps (27%) | 34 fps (27%) |

Play-through of all 5 stages (Medium): landscape 38–52 fps; portrait 19–49 fps.

**Read these with care.** The PC running the emulator (4-core laptop) was at about 50% CPU from other apps during this pass. The same setup measured 55 fps the evening before (rows above), and Low did not beat High consistently, which shows the noise. The firm conclusions are:
- The game work per frame stays small (2.9–6 ms on the emulator).
- No setting fell below about 30 fps on average when the host was quiet.
- Real phones are needed for real numbers.

Other measurements on the same emulator:
- Start-up: 4.9 s to the menu (9.6 s on the first launch after the device boots).
- Memory: about 112 MB (total PSS).
- APK: 6.0 MB.
The emulator uses the PC's graphics card, so these numbers say little about a real budget phone's GPU. **Repeat this table on the cheapest real test phone** (see KNOWN_ISSUES #21).

## How to measure

1. Build with test hooks: `VITE_TEST_HOOKS=1 npm run android:apk` (or run `npm run dev` in a browser).
2. Open the game with `?debug` (browser), or read `window.game.world3d.stats()` over Chrome DevTools (`chrome://inspect`) on a phone.
3. The debug line in a stage shows: fps · threats · draw calls · triangles · textures · quality.
