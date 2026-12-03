import { SourceConfigSchema } from '@os/shared';

import { AppError } from '../../errors';
import { enqueue } from '../../queue';
import { clearSourcePause } from '../collection-state';
import type { DomainCtx } from './ctx';

// 07-api.md §3.2：POST /sources/:code/collect 与 POST /sources/:code/resume。

// 设计未覆盖：manual 来源没有采集 adapter，不可采集；
// 采用返回 409 SOURCE_DISABLED 与消息"手动录入来源不支持采集"。
const MANUAL_SOURCE_CODE = 'manual';
const SOURCE_NOT_FOUND = 'SOURCE_NOT_FOUND';

export async function requestSourceCollect(ctx: DomainCtx, sourceCode: string): Promise<void> {
  if (sourceCode === MANUAL_SOURCE_CODE) {
    throw new AppError('SOURCE_DISABLED', '手动录入来源不支持采集', { httpStatus: 409 });
  }
  const source = await ctx.db.source.findUnique({ where: { code: sourceCode } });
  if (source === null) {
    throw new AppError(SOURCE_NOT_FOUND, `来源不存在：${sourceCode}`, { httpStatus: 404 });
  }
  if (!source.enabled) {
    throw new AppError('SOURCE_DISABLED', `来源未启用：${source.name}`, { httpStatus: 409 });
  }
  if (source.pausedReason !== null) {
    throw new AppError('SOURCE_PAUSED', `来源已暂停：${source.pausedReason}`, { httpStatus: 409 });
  }
  // 数据库 JSON 列先过 Zod 再读取（AGENTS.md §4）
  const config = SourceConfigSchema.safeParse(source.config);
  const listUrls = config.success ? config.data.listUrls : [];
  const searchKeywords = config.success ? (config.data.searchKeywords ?? []) : [];
  // 纯关键词来源（boss_zhipin）listUrls 可为空（2026-12-03）
  if (listUrls.length === 0 && searchKeywords.length === 0) {
    throw new AppError('SOURCE_NOT_CONFIGURED', `来源未配置列表页链接：${source.name}`, {
      httpStatus: 409,
    });
  }
  if (ctx.boss === null) {
    throw new AppError('SERVICE_UNAVAILABLE', '任务队列不可用', { httpStatus: 503 });
  }
  await enqueue(ctx.boss, 'collection', { sourceCode, trigger: 'manual' });
}

export async function resumeSource(ctx: DomainCtx, sourceCode: string): Promise<void> {
  const source = await ctx.db.source.findUnique({
    where: { code: sourceCode },
    select: { id: true },
  });
  if (source === null) {
    throw new AppError(SOURCE_NOT_FOUND, `来源不存在：${sourceCode}`, { httpStatus: 404 });
  }
  // clearSourcePause：清 paused_reason、重置连续失败计数、标记已登录
  await clearSourcePause(ctx.db, sourceCode);
}
