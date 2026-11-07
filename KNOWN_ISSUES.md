# Known Issues

| # | Area | Issue | Plan |
| --- | --- | --- | --- |
| 1 | **Builds** | **Android:** the debug APK works on an Android 15 emulator configured as a budget phone (see CHANGELOG), but **not yet on a real phone**. **iOS:** no build; needs a Mac or a cloud Mac. | Install `builds/sky-shield-0.6.0-debug.apk` on real phones, including the cheapest one available. For iOS, use a Mac with Xcode or a cloud Mac service, plus an Apple Developer account. |
| 18 | Start-up time | About 6 s to the menu on the emulated budget phone, with no loading indicator during the first second or two. | Add a splash or loading art (2D Artist); check on a real phone. |
| 17 | Android permissions | The APK requests `INTERNET` (a Capacitor default). The game itself makes no network calls. | Keep for now (harmless); review before store submission with the Legal Advisor (data-safety form). |
| 2 | **Performance** | **Emulated budget phone** (2 cores, 2 GB, host GPU): the boss stage runs at about 59 fps with 0.5% slow frames, and the game's own work is 2.9 ms per frame. Those emulator cores are a fast desktop CPU, though; a real budget phone's ARM CPU is several times slower. With software graphics (SwiftShader) it runs at 30 fps, but no real phone lacks a GPU. Earlier development-PC figure: 2.1 ms average, 5.3 ms 99th percentile per frame on the boss stage. A low-end Android phone may be 5–8× slower, which is still likely under the 16.7 ms budget but unproven. GPU cost at the internal 1600×900 resolution is also unmeasured. | First thing to check on the cheapest test phone: play `w1_s5` with `?debug` in the dev build (FPS counter), or watch for stutter in the release build. If too slow: lower the internal resolution or the spark count. |
| 3 | Audio | Synthesised placeholder audio; **nobody has listened to it yet** (the test browser runs hidden). | Listen on a real phone; adjust levels in `AudioService.ts`. Produced audio later via the same `IAudioService`. |
| 4 | App id / name | `appId` is the placeholder `com.example.skyshield` and the name "Sky Shield" has no trademark search (NTR-17). | Choose the final id **before the first store upload**: it can't change afterwards. |
| 5 | App icon / splash | Default Capacitor icon and splash screen. | Needs art (2D Artist); generate all sizes with `@capacitor/assets`. |
| 6 | Arabic | All Arabic text was written by the developer and has not had a native-speaker review (NTR-20). | Native review before the test. |
| 7 | Numbers in Arabic | Western digits (0–9) are used. Some markets prefer Eastern Arabic digits (٠–٩). | Decide per market (NTR-19). |
| 8 | Difficulty | Tuned against scripted players, who react instantly. Real children will find it harder. | Use win rate and drop-off from the playtest; adaptive help and Easy assist are the safety nets. |
| 9 | Economy | Prices and rewards are placeholders. Clearing all 5 stages once buys about a third of all upgrades. | Balance Designer, using playtest data. |
| 10 | Tutorial order | Upgrades are taught by the "Upgrade defences" button after wins and the Workshop intro, not by stage 4 itself. | Check in the playtest whether players notice it. |
| 11 | Colour-blind mode | Uses a well-known safe palette but hasn't been tried by colour-blind players or a simulator. | Include at least one colour-blind tester. |
| 12 | Layout | Very wide phones (19.5:9) show blue side bars around the 16:9 game. Workshop cards need a small scroll on ≈375 px tall screens. | Revisit after real-device testing. |
| 13 | HUD | Threats entering at the very top pass briefly behind the HUD bar. The radar and entry arrows cover this. | Revisit after real-device testing. |
| 14 | Quit analytics | `quit_during_stage` with `reason: app_hidden` also fires when a player briefly switches apps and comes back (the game pauses and waits). | Read it as "interrupted"; compare with session notes. |
| 15 | Bundle size | 337 KB gzipped JavaScript (mostly the full Phaser library), 1.5 MB total build. | Fine for the prototype; a custom Phaser build could save ~40% later. |
| 16 | Dev tooling | `window.phaser`, `window.__stage`, `?stage=` and `?debug` exist only in dev builds (stripped from production builds). | None needed. |
