# Economy baseline (0.28.0)

Made with `npm run economy` (tools/economySim.ts): every World 1 stage played 20 times per row by the scripted players from the tests, at Standard difficulty, with no city buildings and no Arsenal stock. Re-run it after any change to prices, rewards, stages, threats or launchers, and compare with this file.

The scripted players react instantly and never misread the screen; real players will lose more. The playtest decides the real difficulty.

**Since 0.28.0**, stages 4 and 5 are at dusk (detection 520 instead of the whole map), so their rows changed: stage 4 is harder without a radar station (careful player 2.80 → 1.37 stars), and its free short-range load ran out in about a third of the careful player's games. The 0.27.0 numbers are in git history.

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
| w1_s4 | careful | 1 | 19/20 | 1.37 | 53 s | 255 | long range 24 / 36, short range 108 / 120 | 35% |
| w1_s4 | careful | 3 | 20/20 | 1.95 | 53 s | 278 | long range 25 / 42, short range 113 / 140 | 20% |
| w1_s4 | careful | 5 | 20/20 | 2.25 | 49 s | 290 | long range 18 / 48, short range 103 / 160 | 0% |
| w1_s4 | beginner | 1 | 18/20 | 1.06 | 55 s | 242 | long range 25 / 36, short range 85 / 120 | 0% |
| w1_s4 | beginner | 3 | 20/20 | 1.40 | 52 s | 256 | long range 23 / 42, short range 79 / 140 | 0% |
| w1_s4 | beginner | 5 | 20/20 | 2.40 | 51 s | 296 | long range 19 / 48, short range 55 / 160 | 0% |
| w1_s5 | careful | 1 | 20/20 | 2.30 | 53 s | 365 | long range 21 / 36, short range 80 / 120 | 0% |
| w1_s5 | careful | 3 | 20/20 | 2.75 | 51 s | 388 | long range 18 / 42, short range 77 / 140 | 0% |
| w1_s5 | careful | 5 | 20/20 | 2.80 | 48 s | 390 | long range 15 / 48, short range 63 / 160 | 0% |
| w1_s5 | beginner | 1 | 19/20 | 1.26 | 55 s | 313 | long range 17 / 36, short range 78 / 120 | 0% |
| w1_s5 | beginner | 3 | 20/20 | 2.50 | 52 s | 375 | long range 18 / 42, short range 60 / 140 | 0% |
| w1_s5 | beginner | 5 | 20/20 | 2.80 | 50 s | 390 | long range 15 / 48, short range 51 / 160 | 0% |

**Earnings:** a perfect first pass of all 5 stages pays 1430 coins; replays pay 50%.
- careful, level 1, coins so far after each stage: 205 → 443 → 702 → 956 → 1321
- beginner, level 1, coins so far after each stage: 205 → 428 → 676 → 918 → 1231

**Everything to buy:** other launchers 350, all upgrades to the top level 3970, all buildings to the top level 5560; total 9880 coins, plus ammo packs (long range 10 for 40, short range 30 for 30).
