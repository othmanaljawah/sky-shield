// Sets the app version everywhere it is written:
//   npm run set-version -- 0.25.0
// package.json and package-lock.json, Android (versionName), iOS (MARKETING_VERSION), and the APK
// file name in README and ACCEPTANCE. The Android versionCode and iOS build number are separate:
// Codemagic sets the iOS build number from its build counter.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const to = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(to ?? '')) {
  console.error('Usage: npm run set-version -- <major.minor.patch>');
  process.exit(1);
}
const root = fileURLToPath(new URL('..', import.meta.url));
const path = (p) => join(root, p);
const pkg = JSON.parse(readFileSync(path('package.json'), 'utf8'));
const from = pkg.version;

/** Replaces every match of `re` in a file; `required` files must contain at least one. */
function edit(file, re, replacement, required = true) {
  const text = readFileSync(path(file), 'utf8');
  if (!re.test(text)) {
    if (required) throw new Error(`${file}: nothing matched ${re}`);
    return;
  }
  writeFileSync(path(file), text.replace(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'), replacement));
}

const esc = from.replace(/\./g, '\\.');
edit('package.json', /"version": "[^"]+"/, `"version": "${to}"`);
const lock = JSON.parse(readFileSync(path('package-lock.json'), 'utf8'));
lock.version = to;
lock.packages[''].version = to;
writeFileSync(path('package-lock.json'), JSON.stringify(lock, null, 2) + '\n');
edit('android/app/build.gradle', /versionName "[^"]+"/, `versionName "${to}"`);
edit('ios/App/App.xcodeproj/project.pbxproj', /MARKETING_VERSION = [^;]+;/, `MARKETING_VERSION = ${to};`);
edit('README.md', new RegExp(`sky-shield-${esc}-debug\\.apk`), `sky-shield-${to}-debug.apk`, false);
edit('docs/ACCEPTANCE.md', new RegExp(`# Acceptance Status \\(${esc}\\)`), `# Acceptance Status (${to})`, false);
edit('docs/ACCEPTANCE.md', new RegExp(`sky-shield-${esc}-debug\\.apk`), `sky-shield-${to}-debug.apk`, false);
console.log(`Version ${from} -> ${to}`);
