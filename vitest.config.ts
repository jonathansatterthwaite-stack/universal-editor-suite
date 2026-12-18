import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{packages,plugins,apps}/*/test/**/*.test.ts', 'scripts/test/*.test.mjs'],
    // Property tests run thousands of random operation sequences.
    testTimeout: 60_000,
  },
});
