# Economy baseline (0.27.0)

Made with `npm run economy` (tools/economySim.ts): every World 1 stage played 20 times per row by the scripted players from the tests, at Standard difficulty, with no city buildings and no Arsenal stock. Re-run it after any change to prices, rewards, stages, threats or launchers, and compare with this file.

The scripted players react instantly and never misread the screen; real players will lose more. The playtest decides the real difficulty.

| Stage | Player | Level | Wins | Avg stars | Avg length | Coins, first win | Interceptors used / free load | Free load ran out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| w1_s1 | careful | 1 | 20/20 | 2.95 | 40 s | 205 | long range 16 / 36 | 0% |
| w1_s1 | careful | 3 | 20/20 | 3.00 | 40 s | 205 | long range 17 / 42 | 0% |
| w1_s1 | careful | 5 | 20/20 | 3.00 | 40 s | 207 | long range 16 / 48 | 0% |
| w1_s1 | beginner | 1 | 20/20 | 2.95 | 40 s | 205 | long range 16 / 36 | 0% |
| w1_s1 | beginner | 3 | 20/20 | 3.00 | 40 s | 205 | long range 17 / 42 | 0% |
| w1_s1 | beginner | 5 | 20/20 | 3.00 | 40 s | 207 | long range 16 / 48 | 0% |
| w1_s2 | careful | 1 | 20/20 | 2.95 | 39 s | 239 | long range 15 / 36, short range 24 / 120 | 0% |
| w1_s2 | careful | 3 | 20/20 | 3.00 | 39 s | 240 | long range 14 / 42, short range 18 / 140 | 0% |
| w1_s2 | careful | 5 | 20/20 | 2.95 | 38 s | 239 | long range 10 / 48, short range 17 / 160 | 0% |
| w1_s2 | beginner | 1 | 20/20 | 2.45 | 40 s | 224 | long range 14 / 36, short range 21 / 120 | 0% |
| w1_s2 | beginner | 3 | 20/20 | 2.75 | 39 s | 233 | long range 13 / 42, short range 18 / 140 | 0% |
| w1_s2 | beginner | 5 | 20/20 | 2.95 | 39 s | 239 | long range 12 / 48, short range 17 / 160 | 0% |
| w1_s3 | careful | 1 | 20/20 | 2.95 | 37 s | 259 | long range 18 / 36, short range 30 / 120 | 0% |
| w1_s3 | careful | 3 | 20/20 | 3.00 | 35 s | 260 | long range 15 / 42, short range 29 / 140 | 0% |
| w1_s3 | careful | 5 | 20/20 | 3.00 | 34 s | 260 | long range 13 / 48, short range 23 / 160 | 0% |
| w1_s3 | beginner | 1 | 20/20 | 2.60 | 38 s | 248 | long range 18 / 36, short range 34 / 120 | 0% |
| w1_s3 | beginner | 3 | 20/20 | 2.70 | 37 s | 251 | long range 16 / 42, short range 29 / 140 | 0% |
| w1_s3 | beginner | 5 | 20/20 | 3.00 | 35 s | 260 | long range 14 / 48, short range 24 / 160 | 0% |
| w1_s4 | careful | 1 | 20/20 | 2.80 | 55 s | 312 | long range 34 / 36, short range 80 / 120 | 30% |
| w1_s4 | careful | 3 | 20/20 | 2.55 | 51 s | 302 | long range 30 / 42, short range 75 / 140 | 0% |
| w1_s4 | careful | 5 | 20/20 | 2.95 | 48 s | 318 | long range 22 / 48, short range 54 / 160 | 0% |
| w1_s4 | beginner | 1 | 17/20 | 1.71 | 56 s | 268 | long range 28 / 36, short range 88 / 120 | 5% |
| w1_s4 | beginner | 3 | 20/20 | 1.90 | 53 s | 276 | long range 26 / 42, short range 93 / 140 | 0% |
| w1_s4 | beginner | 5 | 20/20 | 2.45 | 55 s | 298 | long range 21 / 48, short range 88 / 160 | 0% |
| w1_s5 | careful | 1 | 20/20 | 2.35 | 53 s | 368 | long range 26 / 36, short range 68 / 120 | 0% |
| w1_s5 | careful | 3 | 20/20 | 2.90 | 48 s | 395 | long range 25 / 42, short range 46 / 140 | 0% |
| w1_s5 | careful | 5 | 20/20 | 3.00 | 45 s | 400 | long range 19 / 48, short range 36 / 160 | 0% |
| w1_s5 | beginner | 1 | 19/20 | 1.89 | 54 s | 345 | long range 23 / 36, short range 52 / 120 | 0% |
| w1_s5 | beginner | 3 | 20/20 | 2.25 | 50 s | 363 | long range 21 / 42, short range 42 / 140 | 0% |
| w1_s5 | beginner | 5 | 20/20 | 2.80 | 49 s | 390 | long range 18 / 48, short range 38 / 160 | 0% |

**Earnings:** a perfect first pass of all 5 stages pays 1430 coins; replays pay 50%.
- careful, level 1, coins so far after each stage: 205 → 443 → 702 → 1014 → 1381
- beginner, level 1, coins so far after each stage: 205 → 428 → 676 → 944 → 1289

**Everything to buy:** other launchers 350, all upgrades to the top level 3970, all buildings to the top level 4400; total 8720 coins, plus ammo packs (long range 10 for 40, short range 30 for 30).
