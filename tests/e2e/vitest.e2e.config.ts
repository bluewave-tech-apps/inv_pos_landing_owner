import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const repoRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');

export default defineConfig({
  root: repoRoot,
  test: {
    name: 'bluewave-e2e',
    environment: 'node',
    include: ['tests/e2e/**/*.e2e.test.ts', 'tests/e2e/tier{1,2,3,4}/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.git/**'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    teardownTimeout: 15_000,
    fileParallelism: false,
    reporters: ['verbose'],
    passWithNoTests: false,
  },
});
