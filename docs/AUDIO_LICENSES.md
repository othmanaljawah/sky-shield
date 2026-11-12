# Audio License Register (NTR-16)

State at 0.23.0. Every sound the game plays is listed here with its source and license. Update this file whenever a sound is added or replaced; the Producer signs it off before release.

## Summary

| Source | Count | License | Status |
| --- | --- | --- | --- |
| Synthesised in code (`src/services/AudioService.ts`) | All effects, music, ambience, the siren and the radio chirp | Original work of the project; no third-party material | Placeholder |
| Device speech voice (Web Speech API) | Callouts, where the phone or browser has a voice for the language | Provided by the operating system; nothing is shipped or recorded | Placeholder |
| Recorded or licensed libraries | None | — | Not used yet |

The prototype ships **no audio files**. Nothing was downloaded, sampled or copied.

## Sounds in 0.23.0

| Sound | Channel | Made from | Notes |
| --- | --- | --- | --- |
| Launch whoosh (short-range, long-range) | Effects | Filtered noise sweep, sine thump | Softened by Sound intensity |
| Mid-air burst | Effects | Noise crack + filtered body + sine boom | Softened by Sound intensity |
| Shield hit (thud) | Effects | Sine boom + brown noise | Softened by Sound intensity |
| Threat flight hums (rocket, drones, heavy shell, carrier) | Effects | Oscillator + looping filtered noise | Positional, with Doppler |
| Shield activation and hum | Effects | Sine tones | |
| Radar ping | Effects | Sine tone with echo | Positional |
| Interception sparkle, coins, clicks, wave chime, slow time, blocked | Effects | Sine / triangle / square tones | |
| Margin alert | Cue (never ducked) | Two triangle tones | |
| Siren | Cue (never ducked) | Stepped triangle chime with tremolo | **Invented tone**: three fixed pitches (C5, E5, D5), played twice. Not a sweep and not a two-tone alternation, so it copies no real alert |
| Radio chirp before callouts | Voice | Sine tones + filtered noise | |
| Music: menu, Build mode, stage (5 layers), victory, defeat | Music | Sine / triangle tones, noise hi-hat | Original chord loop (I–vi–IV–V in C) and pentatonic melody |
| Ambience: wind, traffic, passing cars, crowd murmur, birds, crickets, distant bell | Ambience | Filtered white and brown noise, sine chirps, bell partials | Generic; no recordings |

## Safe sound rules (spec section 10)

- No screams, crying or distress voices. No real emergency broadcasts, news audio or military radio.
- The siren is an invented tone (above). Sound intensity **Soft** is the default and lowers it further.
- A call to prayer was **not** synthesised: if it is wanted as ambience, it needs a licensed recording and a cultural review for each market. Generic distant bells are used for now (day, city view only).

## Before release

1. Replace placeholders with produced sounds from the Sound and Music Engineer (recorded Foley or licensed libraries). Record for each file: title, author or library, license type, licence ID or invoice, the date, and the allowed platforms.
2. Record the callout voice with a voice actor in Arabic and English (calm, professional), under a contract that states ownership (NTR-11). The device speech voice is only a stand-in: it is often missing on Android WebView and differs between phones.
3. Keep this register and the Game Art Bible's sound guide in step (NTR-21).
