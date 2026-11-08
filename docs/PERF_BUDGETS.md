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
| Low | ≤ 15,000 (now 14.4k) | ≤ 40 (now 40) | ≤ 160 (measured 121 before city life) | ≤ 60,000 (measured 45k) | ≤ 3 |
| Medium | ≤ 25,000 (now 23.5k) | ≤ 55 (now 48) | ≤ 170 (measured 124 before city life) | ≤ 70,000 (measured 48k) | ≤ 3 |
| High | ≤ 30,000 (now 26.3k) | ≤ 60 (now 50) | ≤ 340 (measured 250 before city life, includes shadow pass) | ≤ 140,000 (measured 98k) | ≤ 3 |

"Busiest" means the boss stage (`w1_s5`) at about 30 threats on screen.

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
