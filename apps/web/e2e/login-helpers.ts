import type { Page } from '@playwright/test';

// 08-web.md §5：E2E 共用辅助。管理员密码与 playwright.config.ts 保持一致。
export const ADMIN_PASSWORD = 'e2e-admin-password';

export async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('管理员密码').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登录' }).click();
  await page.waitForURL('/');
}
