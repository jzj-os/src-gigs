import { expect, test } from '@playwright/test';

import { cookieLogin } from './login-helpers';
import { createAndAnalyze } from './opportunity-helpers';

// 08-web.md §5 用例 4 的延伸：标记"已接单" → 填执行记录 → 收益统计页出现数据。
// 用 cookieLogin 而非 apiLogin：全套用例的登录次数已到限流额度（5 次/分钟）。
test.describe('收益统计页', () => {
  test('接单并填写执行记录后，/analytics 出现成交总额与转化率', async ({ page }) => {
    test.setTimeout(90_000);
    await cookieLogin(page);
    const title = `E2E 收益 ${Date.now()}`;
    const id = await createAndAnalyze(page, title);

    // 详情页：标记已接单，填写执行记录（成交 8000 元、实际 14 小时）
    await page.goto(`/opportunities/${id}`);
    await page.getByRole('button', { name: '→ 已接单' }).click();
    await page.getByRole('button', { name: '确认', exact: true }).click();
    await page.getByLabel('成交金额（元）').fill('8000');
    await page.getByLabel('实际工时（小时）').fill('14');
    await page.getByRole('button', { name: '保存执行记录' }).click();
    await expect(page.getByText(/实际净收入/)).toBeVisible({ timeout: 10_000 });

    // 收益统计页：指标卡与分类表格出现该商机数据
    await page.goto('/analytics');
    await expect(page.getByRole('heading', { name: '收益统计' })).toBeVisible();
    await expect(page.getByText('成交总额').first()).toBeVisible();
    await expect(page.getByText('¥8,000').first()).toBeVisible();
    await expect(page.getByText('100.0%').first()).toBeVisible();
    await expect(page.getByText('14 小时').first()).toBeVisible();

    // 切换时间范围重新查询
    await page.getByLabel('时间范围').selectOption('30');
    await expect(page.getByRole('heading', { name: '收益统计' })).toBeVisible();
    await expect(page.getByText('¥8,000').first()).toBeVisible();
  });
});
