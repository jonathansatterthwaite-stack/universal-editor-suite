import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{packages,plugins}/*/test/**/*.test.ts'],
    // Property tests run thousands of random operation sequences.
    testTimeout: 60_000,
  },
});
