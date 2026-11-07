// Runs the Android Gradle wrapper by full path on any OS:
//   node tools/gradle.mjs assembleDebug
// (Some shells don't run programs from the current folder by name, so we never rely on that.)

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const androidDir = fileURLToPath(new URL('../android/', import.meta.url));
const win = process.platform === 'win32';
const wrapper = join(androidDir, win ? 'gradlew.bat' : 'gradlew');
const result = spawnSync(wrapper, process.argv.slice(2), { cwd: androidDir, stdio: 'inherit', shell: win });
process.exit(result.status ?? 1);
