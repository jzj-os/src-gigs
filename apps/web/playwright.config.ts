import { defineConfig } from '@playwright/test';

// 08-web.md §5 / AGENTS.md §2.1：E2E 用 FakeLlm（worker LLM_FAKE=true）
// 与测试数据库 order_scout_test，覆盖关键用户流程。
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://order_scout:change_me@127.0.0.1:5432/order_scout_test';

const SHARED_ENV = {
  ...process.env,
  DATABASE_URL: TEST_DATABASE_URL,
  SERVER_PORT: '3100',
  ADMIN_PASSWORD: 'e2e-admin-password',
  COOKIE_SECRET: 'c'.repeat(32),
  LOG_LEVEL: 'warn',
};

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5174',
  },
  webServer: [
    {
      command: 'pnpm --filter @os/server exec tsx src/main.ts',
      url: 'http://127.0.0.1:3100/health',
      reuseExistingServer: true,
      timeout: 60_000,
      env: SHARED_ENV,
    },
    {
      command: 'pnpm --filter @os/worker exec tsx src/main.ts',
      url: 'http://127.0.0.1:3100/health',
      reuseExistingServer: true,
      timeout: 60_000,
      env: { ...SHARED_ENV, LLM_FAKE: 'true' },
    },
    {
      command: 'pnpm --filter @os/web exec vite --port 5174 --strictPort --host 127.0.0.1',
      url: 'http://127.0.0.1:5174',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
