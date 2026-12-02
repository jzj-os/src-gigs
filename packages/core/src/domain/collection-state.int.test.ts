import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createDomainHarness, type DomainHarness } from '../testing/domain-harness';
import {
  clearSourcePause,
  recordCollectionFailure,
  recordCollectionSuccess,
  PAUSE_REASON_BY_CODE,
} from './collection-state';

const NOW = () => new Date('2026-11-28T04:00:00.000Z');

describe('采集来源状态（集成）', () => {
  let harness: DomainHarness;

  beforeAll(async () => {
    harness = await createDomainHarness();
  });

  beforeEach(async () => {
    await harness.reset();
    await harness.seedSource('zbj');
  });

  afterAll(async () => {
    await harness.close();
  });

  it('暂停文案映射覆盖 06 §6 表格', () => {
    expect(PAUSE_REASON_BY_CODE.SESSION_EXPIRED()).toBe('登录已失效');
    expect(PAUSE_REASON_BY_CODE.CHALLENGE_DETECTED()).toBe('出现验证页面');
    expect(PAUSE_REASON_BY_CODE.ACCESS_RESTRICTED('访问受限（HTTP 403）')).toBe(
      '访问受限（HTTP 403）',
    );
  });

  it('SESSION_EXPIRED 暂停来源并写 collector.failed 事件', async () => {
    await recordCollectionFailure(harness.db, 'zbj', {
      errorCode: 'SESSION_EXPIRED',
      message: '登录已失效',
      retryable: false,
    });

    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'zbj' } });
    expect(source.pausedReason).toBe('登录已失效');
    expect(source.sessionStatus).toBe('logged_out');
    const event = await harness.db.outboxEvent.findFirstOrThrow({
      where: { eventType: 'collector.failed' },
    });
    expect(event.entityId).toBe(source.id);
    expect(event.payload).toMatchObject({
      data: { sourceCode: 'zbj', errorCode: 'SESSION_EXPIRED' },
    });
  });

  it('CHALLENGE_DETECTED 暂停时 sessionStatus 置为 challenge', async () => {
    await recordCollectionFailure(harness.db, 'zbj', {
      errorCode: 'CHALLENGE_DETECTED',
      message: '检测到验证页面，已停止采集',
      retryable: false,
    });

    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'zbj' } });
    expect(source.pausedReason).toBe('出现验证页面');
    expect(source.sessionStatus).toBe('challenge');
  });

  it('跳转与页面结构变化的暂停文案', () => {
    expect(PAUSE_REASON_BY_CODE.UNEXPECTED_REDIRECT()).toBe('跳转到非预期域名');
    expect(PAUSE_REASON_BY_CODE.PAGE_STRUCTURE_CHANGED()).toBe('页面结构变化，需更新解析器');
  });

  it('可重试错误 consecutiveFailures 加一并保持未暂停', async () => {
    await recordCollectionFailure(harness.db, 'zbj', {
      errorCode: 'SOURCE_UNAVAILABLE',
      message: 'M',
      retryable: true,
    });
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'zbj' } });
    expect(source.consecutiveFailures).toBe(1);
    expect(source.pausedReason).toBeNull();
  });

  it('可重试错误达到 3 次后暂停并写事件', async () => {
    for (let i = 0; i < 3; i += 1) {
      await recordCollectionFailure(harness.db, 'zbj', {
        errorCode: 'SOURCE_UNAVAILABLE',
        message: 'M',
        retryable: true,
      });
    }
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'zbj' } });
    expect(source.consecutiveFailures).toBe(0);
    expect(source.pausedReason).toBe('连续失败 3 次');
    const event = await harness.db.outboxEvent.findFirstOrThrow({
      where: { eventType: 'collector.failed' },
    });
    expect(event.payload).toMatchObject({ data: { errorCode: 'SOURCE_UNAVAILABLE' } });
  });

  it('成功时清零 consecutiveFailures 并记录 lastCollectedAt', async () => {
    await recordCollectionFailure(harness.db, 'zbj', {
      errorCode: 'SOURCE_UNAVAILABLE',
      message: 'M',
      retryable: true,
    });
    await recordCollectionSuccess(harness.db, 'zbj', NOW());
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'zbj' } });
    expect(source.consecutiveFailures).toBe(0);
    expect(source.lastCollectedAt).toEqual(NOW());
  });

  it('SOURCE_IN_USE（并发锁冲突）不计数、不暂停、不写事件', async () => {
    // 设计扩展（增量采集验证结论）：定时与手动触发并发时BrowserManager
    // 抛 SOURCE_IN_USE，这不是来源本身的故障，下轮自然恢复
    await recordCollectionFailure(harness.db, 'zbj', {
      errorCode: 'SOURCE_IN_USE',
      message: '该来源正在被使用，请稍后再试',
      retryable: false,
    });
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'zbj' } });
    expect(source.pausedReason).toBeNull();
    expect(source.consecutiveFailures).toBe(0);
    const events = await harness.db.outboxEvent.findMany({
      where: { eventType: 'collector.failed' },
    });
    expect(events).toHaveLength(0);
  });

  it('clearSourcePause 清除暂停并标记已登录', async () => {
    await recordCollectionFailure(harness.db, 'zbj', {
      errorCode: 'SESSION_EXPIRED',
      message: 'M',
      retryable: false,
    });
    await clearSourcePause(harness.db, 'zbj');
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'zbj' } });
    expect(source.pausedReason).toBeNull();
    expect(source.sessionStatus).toBe('logged_in');
  });
});
