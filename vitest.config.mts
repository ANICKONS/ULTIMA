import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(import.meta.dirname, 'shared'),
      '@backend': resolve(import.meta.dirname, 'backend'),
      '@frontend': resolve(import.meta.dirname, 'frontend'),
    },
  },
  test: {
    include: ['backend/**/*.test.ts', 'shared/**/*.test.ts', 'frontend/**/*.test.{ts,tsx}'],
    environment: 'node',
    restoreMocks: true,
  },
});
