import { sign } from '@fastify/cookie';
import type { Page } from '@playwright/test';

import { SESSION_COOKIE_NAME, SESSION_TTL_DAYS } from '../../../apps/server/src/session';

// 08-web.md §5：E2E 共用辅助。管理员密码与 playwright.config.ts 保持一致。
export const ADMIN_PASSWORD = 'e2e-admin-password';

export async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('管理员密码').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登录' }).click();
  await page.waitForURL('/');
}

// 直接写入签名会话 cookie（不调用 /auth/login）——E2E 全套用例数超过
// 登录限流窗口（07 §6 必测 5 次/分钟），避免用例间相互挤掉限流额度。
// cookieSecret 与 playwright.config.ts 的 COOKIE_SECRET 保持一致。
const COOKIE_SECRET = 'c'.repeat(32);

export async function cookieLogin(page: Page): Promise<void> {
  const expiry = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  const signed = sign(expiry.toISOString(), COOKIE_SECRET);
  await page
    .context()
    .addCookies([{ name: SESSION_COOKIE_NAME, value: signed, domain: '127.0.0.1', path: '/' }]);
}
