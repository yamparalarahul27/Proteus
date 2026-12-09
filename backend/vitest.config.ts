import { defineConfig } from 'vitest/config';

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
          env: {
            DATABASE_URL_TEST: process.env.DATABASE_URL_TEST ?? 'postgres://ltl:ltl@127.0.0.1:5434/ltl_test',
          },
        },
      },
    ],
  },
});
