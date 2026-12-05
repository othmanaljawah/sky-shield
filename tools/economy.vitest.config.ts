import { defineConfig } from 'vitest/config';

// Separate from the test suite: runs only the economy report (npm run economy).
export default defineConfig({
  test: { environment: 'node', include: ['tools/economy.run.ts'], testTimeout: 600000 },
});
