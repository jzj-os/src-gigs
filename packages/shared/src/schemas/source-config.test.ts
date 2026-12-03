import { describe, expect, it } from 'vitest';

import { SourceConfigSchema } from './source-config';

describe('SourceConfigSchema 的 cdpEndpoint 字段', () => {
  it('不传时为 undefined（现有来源配置不受影响）', () => {
    const config = SourceConfigSchema.parse({});
    expect(config.cdpEndpoint).toBeUndefined();
  });

  it('接受合法的 http URL（CDP 调试端点）', () => {
    const config = SourceConfigSchema.parse({ cdpEndpoint: 'http://127.0.0.1:9222' });
    expect(config.cdpEndpoint).toBe('http://127.0.0.1:9222');
  });

  it.each(['not-a-url', 42])('非法值 %s 时解析失败', (value) => {
    expect(() => SourceConfigSchema.parse({ cdpEndpoint: value })).toThrow();
  });
});
