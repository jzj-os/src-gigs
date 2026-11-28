import { expect, test } from '@playwright/test';

import { ADMIN_PASSWORD } from './login-helpers';

// 08-web.md §5 用例 1：登录
test.describe('用例 1：登录', () => {
  test('未登录访问 Dashboard 跳转登录页，输入正确密码后进入', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel('管理员密码').fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: '登录' }).click();

    await page.waitForURL('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });

  test('错误密码显示错误信息', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('管理员密码').fill('wrong-password-123');
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page.getByText(/登录失败|密码/).first()).toBeVisible();
  });
});
