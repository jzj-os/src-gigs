import { describe, expect, it } from 'vitest';

import { parsePayload } from './definitions';
import { singletonOptionsFor } from './index';

describe('队列 payload schema（03 §7）', () => {
  it('collection 合法 payload 通过并保留可选 url', () => {
    const payload = parsePayload('collection', {
      sourceCode: 'zbj',
      trigger: 'manual',
      url: 'https://example.com/x',
    });

    expect(payload).toEqual({ sourceCode: 'zbj', trigger: 'manual', url: 'https://example.com/x' });
  });

  it('collection 的 trigger 只接受枚举值', () => {
    expect(() => parsePayload('collection', { sourceCode: 'zbj', trigger: 'hacker' })).toThrow();
  });

  it('analysis 的 opportunityId 必须是 uuid，forceCategory 只接受两类', () => {
    expect(() => parsePayload('analysis', { opportunityId: 'not-a-uuid' })).toThrow();
    expect(() =>
      parsePayload('analysis', {
        opportunityId: '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4a',
        forceCategory: 'other',
      }),
    ).toThrow();
    expect(
      parsePayload('analysis', {
        opportunityId: '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4a',
        forceCategory: 'automation',
      }),
    ).toEqual({
      opportunityId: '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4a',
      forceCategory: 'automation',
    });
  });

  it('maintenance 的 task 只接受三种', () => {
    expect(parsePayload('maintenance', { task: 'rescore_all' })).toEqual({ task: 'rescore_all' });
    expect(() => parsePayload('maintenance', { task: 'reindex' })).toThrow();
  });
});

// 10-rl-monitor.md：RL 监测队列。全局单例（每个浏览器串行检查），站点与账号可选。
describe('rl-monitor 队列定义（T-24）', () => {
  it('合法 payload：只带触发方式，或再带站点与账号', () => {
    expect(parsePayload('rlMonitor', { trigger: 'schedule' })).toEqual({ trigger: 'schedule' });
    expect(
      parsePayload('rlMonitor', { trigger: 'cli', site: 'talents_ai', account: 'main' }),
    ).toEqual({ trigger: 'cli', site: 'talents_ai', account: 'main' });
  });

  it('未知参数、非法站点、非法触发方式都被拒绝', () => {
    expect(() => parsePayload('rlMonitor', { trigger: 'schedule', foo: 1 })).toThrow();
    expect(() => parsePayload('rlMonitor', { trigger: 'schedule', site: 'nope' })).toThrow();
    expect(() => parsePayload('rlMonitor', { trigger: 'auto' })).toThrow();
  });

  it('单例键与站点、账号无关：整轮检查全局只跑一个', () => {
    expect(singletonOptionsFor('rlMonitor', { trigger: 'schedule' })).toEqual({
      singletonKey: 'rl-monitor',
      singletonSeconds: 15 * 60,
    });
    expect(singletonOptionsFor('rlMonitor', { trigger: 'cli', site: 'siriser' }).singletonKey).toBe(
      'rl-monitor',
    );
  });
});
