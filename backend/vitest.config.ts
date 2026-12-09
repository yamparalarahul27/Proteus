import { defineConfig } from 'vitest/config';
import { DEFAULT_DATABASE_URL_TEST } from './src/config/env.js';

export default defineConfig({
  envDir: false,
  test: {
    reporters: ['default', 'json'],
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['test/unit/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['test/integration/**/*.test.ts'],
          fileParallelism: false,
          globalSetup: ['./test/support/db-setup.ts'],
          env: {
            DATABASE_URL_TEST: process.env.DATABASE_URL_TEST ?? DEFAULT_DATABASE_URL_TEST,
          },
        },
      },
    ],
  },
});
