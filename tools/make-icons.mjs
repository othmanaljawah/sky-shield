// Renders the placeholder app icon and splash art (original vector art in the
// game's style: calm sky, shield dome over a cartoon city) into assets/*.png,
// which `npx capacitor-assets generate` turns into every Android/iOS size.
//
//   node tools/make-icons.mjs && npx capacitor-assets generate
//
// Placeholder only: replace with the 2D Artist's final icon before release.

import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

const out = new URL('../assets/', import.meta.url);
mkdirSync(out, { recursive: true });

const sky = `
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#5fb8ff"/>
      <stop offset="1" stop-color="#d9f2ff"/>
    </linearGradient>
  </defs>`;

/** City under a glowing dome, drawn inside a 1024 box centred on (512, 512). Kept inside the
 *  central ~62% so Android's adaptive-icon masks (circle, squircle) never cut it. */
function cityArt() {
  const buildings = [
    [330, 150, '#ffc36b'], [400, 230, '#ff9f8a'], [470, 290, '#9fd6ff'],
    [540, 210, '#c3a6ff'], [610, 260, '#ffe08a'], [680, 170, '#8fe3c5'],
  ];
  const ground = 690;
  const b = buildings.map(([x, h, c]) => {
    const windows = [];
    for (let y = ground - h + 22; y < ground - 24; y += 34) {
      windows.push(`<rect x="${x + 12}" y="${y}" width="14" height="18" rx="3" fill="#fff" opacity="0.75"/>`);
      windows.push(`<rect x="${x + 36}" y="${y}" width="14" height="18" rx="3" fill="#fff" opacity="0.75"/>`);
    }
    return `<rect x="${x}" y="${ground - h}" width="62" height="${h}" rx="10" fill="${c}"/>${windows.join('')}`;
  }).join('');
  // Order matters: dome glow behind the buildings, rim in front, so the city stays vivid.
  return `
    <g transform="translate(512 540) scale(1.12) translate(-512 -540)">
    <path d="M 236 ${ground} A 276 330 0 0 1 788 ${ground} Z" fill="#c9f3ff" opacity="0.55"/>
    <rect x="236" y="${ground}" width="552" height="40" rx="20" fill="#5aa94c"/>
    ${b}
    <path d="M 236 ${ground} A 276 330 0 0 1 788 ${ground}" fill="none" stroke="#ffffff" stroke-width="16" opacity="0.95"/>
    <path d="M 300 ${ground - 150} A 220 260 0 0 1 420 ${ground - 290}" fill="none" stroke="#ffffff" stroke-width="14" stroke-linecap="round" opacity="0.6"/>
    <g fill="#fff3a0">
      <path d="M 700 300 l 12 30 l 30 12 l -30 12 l -12 30 l -12 -30 l -30 -12 l 30 -12 z"/>
      <path d="M 330 330 l 8 20 l 20 8 l -20 8 l -8 20 l -8 -20 l -20 -8 l 20 -8 z"/>
    </g>
    </g>`;
}

const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);

// iOS / legacy icon: full square with sky background.
await sharp(svg(1024, 1024, `${sky}<rect width="1024" height="1024" fill="url(#sky)"/>${cityArt()}`)).png().toFile(new URL('icon-only.png', out).pathname.slice(1));
// Android adaptive icon: separate foreground (transparent) and background layers.
await sharp(svg(1024, 1024, cityArt())).png().toFile(new URL('icon-foreground.png', out).pathname.slice(1));
await sharp(svg(1024, 1024, `${sky}<rect width="1024" height="1024" fill="url(#sky)"/>`)).png().toFile(new URL('icon-background.png', out).pathname.slice(1));
// Splash: sky with the city art in the middle (small, so it suits every screen shape).
const splashBody = (bg) => `${sky}<rect width="2732" height="2732" fill="${bg}"/><g transform="translate(1366 1366) scale(1.1) translate(-512 -512)">${cityArt()}</g>`;
await sharp(svg(2732, 2732, splashBody('url(#sky)'))).png().toFile(new URL('splash.png', out).pathname.slice(1));
await sharp(svg(2732, 2732, splashBody('#2b4f7a'))).png().toFile(new URL('splash-dark.png', out).pathname.slice(1));
console.log('Wrote assets/icon-only.png, icon-foreground.png, icon-background.png, splash.png, splash-dark.png');
