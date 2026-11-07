import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  // Relative base so the same build works from a web host and inside Capacitor.
  base: './',
  server: { port: 5173, host: true },
  build: { target: 'es2020', chunkSizeWarningLimit: 2000 },
  // App version is stamped into play-data exports so results can be matched to a build.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
});
