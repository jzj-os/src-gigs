import { describe, expect, it } from 'vitest';

import {
  AutomationAnalysisSchema,
  ClassificationSchema,
  ProjectAnalysisSchema,
} from '@os/shared';

import { createFakeLlm } from './fake-llm';

const USER_MESSAGES = [{ role: 'user' as const, content: '测试需求文本' }];

describe('createFakeLlm 内置默认脚本', () => {
  it('classify 返回 development 且置信度 0.9，可通过 ClassificationSchema', async () => {
    const llm = createFakeLlm({});
    const res = await llm.complete({
      system: 'skill: classify',
      messages: USER_MESSAGES,
      maxOutputTokens: 1000,
      signal: new AbortController().signal,
    });
    expect(res.stopReason).toBe('stop');
    const parsed = ClassificationSchema.parse(JSON.parse(res.text));
    expect(parsed.category).toBe('development');
    expect(parsed.confidence).toBe(0.9);
  });

  it('project-scout 返回可通过 ProjectAnalysisSchema 的完整输出', async () => {
    const llm = createFakeLlm({});
    const res = await llm.complete({
      system: 'skill: project-scout',
      messages: USER_MESSAGES,
      maxOutputTokens: 8000,
      signal: new AbortController().signal,
    });
    const parsed = ProjectAnalysisSchema.parse(JSON.parse(res.text));
    expect(parsed.commercialValue.level).toBe(3);
    expect(parsed.commercialValue.confidence).toBe(0.6);
    expect(parsed.commercialValue.evidence).toHaveLength(1);
    expect(parsed.estimatedEffort.developmentHours).toBeGreaterThan(0);
  });

  it('automation-scout 返回可通过 AutomationAnalysisSchema 的完整输出', async () => {
    const llm = createFakeLlm({});
    const res = await llm.complete({
      system: 'skill: automation-scout',
      messages: USER_MESSAGES,
      maxOutputTokens: 8000,
      signal: new AbortController().signal,
    });
    const parsed = AutomationAnalysisSchema.parse(JSON.parse(res.text));
    expect(parsed.feasibility.level).toBe(3);
    expect(parsed.workflow.length).toBeGreaterThanOrEqual(1);
    expect(parsed.effort.setupHours).toBeGreaterThanOrEqual(0);
  });

  it('自定义脚本优先于内置默认', async () => {
    const llm = createFakeLlm({
      classify: [
        JSON.stringify({ category: 'automation', confidence: 0.8, reason: '自定义' }),
      ],
    });
    const res = await llm.complete({
      system: 'skill: classify',
      messages: USER_MESSAGES,
      maxOutputTokens: 1000,
      signal: new AbortController().signal,
    });
    const parsed = ClassificationSchema.parse(JSON.parse(res.text));
    expect(parsed.category).toBe('automation');
    expect(parsed.reason).toBe('自定义');
  });
});
