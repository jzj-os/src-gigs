import { describe, expect, it } from 'vitest';

import { parsePayload } from './definitions';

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
