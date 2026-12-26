import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // AGENTS.md §2.1：单元测试无 I/O，集成测试用测试数据库，文件名区分
    projects: [
      {
        test: {
          name: 'unit',
          include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts'],
          exclude: ['**/*.int.test.ts', '**/node_modules/**', '**/dist/**'],
        },
      },
      {
        test: {
          name: 'int',
          include: ['packages/*/src/**/*.int.test.ts', 'apps/*/src/**/*.int.test.ts'],
          exclude: ['**/node_modules/**', '**/dist/**'],
          // 集成测试共用一个测试数据库，文件间必须串行
          fileParallelism: false,
          // 集成测试的 DATABASE_URL 等环境由 .env.test 提供（T-03 落地）
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: [
        'packages/*/src/**',
        'apps/server/src/**',
        'apps/worker/src/**',
        'apps/mcp/src/**',
      ],
      exclude: [
        '**/index.ts',
        '**/src/main.ts',
        '**/*.test.ts',
        '**/*.int.test.ts',
        '**/src/testing/**',
        '**/src/generated/**',
      ],
      // AGENTS.md §2.2：scoring ≥95%，其余 ≥80%
      thresholds: {
        lines: 80,
        branches: 80,
        'packages/core/src/scoring/**': { lines: 95, branches: 95 },
      },
    },
  },
});
