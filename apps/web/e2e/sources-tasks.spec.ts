import { expect, test } from '@playwright/test';
import { createDb, TEST_DATABASE_URL } from '@os/core/testing';

import { cookieLogin } from './login-helpers';

// 08-web.md §5 / T-18 验收：来源启用（定时采集）前的确认对话框、
// 恢复按钮，以及任务中心展示采集任务与 dead 事件重试
test.describe('来源管理与任务中心', () => {
  test('确认对话框开启定时采集、恢复暂停来源、采集任务与通知重试', async ({ page }) => {
    test.setTimeout(60_000);
    await cookieLogin(page);
    const db = createDb(TEST_DATABASE_URL);
    try {
      await db.source.updateMany({
        where: { code: 'zbj' },
        data: { enabled: true, pausedReason: '登录已失效', sessionStatus: 'logged_out' },
      });
      const inn = await db.source.findUniqueOrThrow({ where: { code: 'programmer_inn' } });

      // 信息架构重整后来源管理并入后台管理页（默认子 tab 即来源管理）
      await page.goto('/admin');

      // 开启定时采集：先弹确认对话框
      const innCard = page.locator('section', { hasText: '程序员客栈' });
      await innCard.getByRole('checkbox', { name: '定时采集' }).click();
      await expect(page.getByText('请确认已阅读该平台服务条款')).toBeVisible();
      await page.getByRole('button', { name: '取消' }).click();
      await expect(innCard.getByRole('checkbox', { name: '定时采集' })).not.toBeChecked();
      await innCard.getByRole('checkbox', { name: '定时采集' }).click();
      await page.getByRole('button', { name: '确认开启' }).click();
      await expect(innCard.getByRole('checkbox', { name: '定时采集' })).toBeChecked();

      // manual 来源不可采集：立即采集显示 409 的错误信息
      const manualCard = page.locator('section', { hasText: '手动录入' });
      await manualCard.getByRole('button', { name: '立即采集' }).click();
      await expect(manualCard.getByText('手动录入来源不支持采集')).toBeVisible();

      // 暂停来源显示原因与恢复按钮
      const zbjCard = page.locator('section', { hasText: '猪八戒网' });
      await expect(zbjCard.getByText('已暂停：登录已失效')).toBeVisible();
      await zbjCard.getByRole('button', { name: '恢复' }).click();
      await expect(zbjCard.getByText('已暂停：登录已失效')).toBeHidden();

      // 任务中心：采集 Tab 展示采集任务
      await db.collectionTask.create({
        data: {
          sourceId: inn.id,
          trigger: 'manual',
          status: 'succeeded',
          itemsFound: 4,
          itemsCreated: 2,
          itemsUpdated: 1,
          itemsSkipped: 1,
          startedAt: new Date(),
          finishedAt: new Date(),
        },
      });
      const opp = await db.opportunity.findFirstOrThrow();
      await db.outboxEvent.create({
        data: {
          eventType: 'opportunity.qualified',
          entityId: opp.id,
          payload: {},
          status: 'dead',
          attempts: 3,
        },
      });

      // 任务中心是后台管理页的子 tab，用 query param 直接打开
      await page.goto('/admin?tab=tasks');
      const row = page.getByRole('row').filter({ hasText: '程序员客栈' });
      await expect(row).toBeVisible();
      await expect(row.getByText('4 / 2 / 1 / 1 / 0')).toBeVisible();

      // 通知 Tab：dead 事件点"重试"后该行变为待发送
      await page.getByRole('button', { name: '通知' }).click();
      const deadRow = page
        .getByRole('row')
        .filter({ hasText: '商机达标' })
        .filter({ hasText: '已死信' });
      await expect(deadRow).toBeVisible();
      await deadRow.getByRole('button', { name: '重试' }).click();
      const retriedRow = page
        .getByRole('row')
        .filter({ hasText: '商机达标' })
        .filter({ hasText: '待发送' });
      await expect(retriedRow).toBeVisible();
      await expect(deadRow).toBeHidden();
    } finally {
      await db.$disconnect();
    }
  });
});
