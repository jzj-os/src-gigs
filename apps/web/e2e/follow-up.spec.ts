import { expect, test } from '@playwright/test';

import { apiLogin, createAndAnalyze } from './opportunity-helpers';

// 08-web.md §5 用例 3：列表筛选高分商机 → 标记"重点跟进"（选原因）→
// 状态更新、时间线出现记录
test.describe('用例 3：筛选高分并标记重点跟进', () => {
  test('分数筛选后通过快速状态菜单更新状态并写入时间线', async ({ page }) => {
    test.setTimeout(90_000);
    await apiLogin(page);
    const title = `E2E 高分单 ${Date.now()}`;
    await createAndAnalyze(page, title);

    await page.goto('/opportunities');
    await page.getByLabel('最低分数').fill('50');
    // 筛选后只剩高分商机（FakeLlm 默认 59 分，黄色徽章区间）
    const row = page.getByRole('link', { name: title }).locator('xpath=ancestor::tr');
    await expect(row).toBeVisible();

    // 快速状态菜单 → 重点跟进
    await row.locator('summary').click();
    await row.getByRole('button', { name: '重点跟进' }).click();
    await page.getByLabel('原因').selectOption('high_score');
    await page.getByRole('button', { name: '确认' }).click();

    // 列表行状态更新
    await expect(row.getByText('重点跟进').first()).toBeVisible({ timeout: 10_000 });

    // 详情时间线出现记录（列表页 AI Top-5 榜与表格会出现同名链接，限定表格行内）
    await row.getByRole('link', { name: title }).click();
    await page.waitForURL(/\/opportunities\/[0-9a-f-]{36}$/);
    await expect(page.getByText('→ 重点跟进').first()).toBeVisible({ timeout: 10_000 });
  });
});
