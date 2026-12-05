# Security Remediation Log

| Date | ID | Change | Files | Verification | Status |
| --- | --- | --- | --- | --- | --- |
| 2026-11-13 | V-01 | A Content-Security-Policy is added to production builds by a Vite plugin (`apply: 'build'`; the dev server is unchanged) | `vite.config.ts` | `npm run build`: the `<meta>` is in `dist/index.html`. The production build was played in a browser with 0 violations and 0 console errors | Verified |
| 2026-11-13 | V-02 | Ignore rules for env files, Apple/Android signing keys, certificates and Firebase configs (`.env.example` still allowed) | `.gitignore` | `git check-ignore` | Verified |
| 2026-11-13 | V-03 | FileProvider limited to the app cache (`external-path` removed) | `android/app/src/main/res/xml/file_paths.xml` | Config review against `FileExportService` (writes to `Directory.Cache`) | Pending device test |
| 2026-11-13 | V-04 | The play-data store is validated on load: only an array of well-formed events is accepted | `src/services/LocalAnalyticsService.ts`, `tests/milestone7.test.ts` | New test (5 damaged inputs, valid events kept); 186/186 tests pass | Verified |
| 2026-11-13 | — | Preview server entry for checking the production build | `.claude/launch.json` | Used for the V-01 browser check | Done |

**Dependencies updated or removed:** none (see V-08 in the report).

**Environment variable changes:** none. The project uses one optional build variable, `VITE_TEST_HOOKS=1`, which is for test builds only. Do not set it for builds that go to testers or stores.

**Regression:** `tsc --noEmit` clean; `vitest run` 23 files, 186 tests passed.
