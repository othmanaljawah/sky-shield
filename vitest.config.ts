import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The full-stage simulation tests take a few seconds each; 20 s keeps them from
  // timing out when the machine is busy (for example, a build running alongside).
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 20000 },
});
