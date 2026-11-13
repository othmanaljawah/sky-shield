import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Content-Security-Policy for the built game (web and Capacitor). Everything the game needs is in the
// bundle: scripts, styles, fonts, content JSON. Nothing is loaded from or sent to other sites.
// - style-src 'unsafe-inline': the UI sets element styles and Phaser/three.js add style attributes.
// - img-src data: blob:: textures drawn on canvas and the play-data download link.
// Only added to production builds: the dev server needs inline scripts and a websocket for hot reload.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<head>', `<head>
    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
  };
}

export default defineConfig({
  plugins: [contentSecurityPolicy()],
  // Relative base so the same build works from a web host and inside Capacitor.
  base: './',
  server: { port: 5173, host: true },
  build: { target: 'es2020', chunkSizeWarningLimit: 2000 },
  // App version is stamped into play-data exports so results can be matched to a build.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
});
