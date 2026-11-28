import { expect, test } from '@playwright/test';

import { apiLogin, createAndAnalyze } from './opportunity-helpers';

// 08-web.md §5 用例 4：标记"已接单" → 填写执行记录 → 显示实际时薪
test.describe('用例 4：接单与执行记录', () => {
  test('标记已接单后保存执行记录并回显实际时薪与偏差', async ({ page }) => {
    test.setTimeout(90_000);
    await apiLogin(page);
    const title = `E2E 接单 ${Date.now()}`;
    const id = await createAndAnalyze(page, title);

    // 详情页：状态操作 → 已接单（accepted 无需原因）
    await page.goto(`/opportunities/${id}`);
    await page.getByRole('button', { name: '→ 已接单' }).click();
    await page.getByRole('button', { name: '确认', exact: true }).click();
    await expect(page.getByRole('heading', { name: '执行记录' })).toBeVisible({ timeout: 10_000 });

    // 填写执行记录：FakeLlm 默认估算 28 小时，实际 14 小时 → 偏差 -50.0%
    await page.getByLabel('成交金额（元）').fill('8000');
    await page.getByLabel('实际工时（小时）').fill('14');
    await page.getByRole('button', { name: '保存执行记录' }).click();

    // 保存后回显实际净收入、实际时薪、工时偏差
    await expect(page.getByText(/实际净收入/)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/¥571\.43/)).toBeVisible();
    await expect(page.getByText('-50.0%')).toBeVisible();
  });
});
