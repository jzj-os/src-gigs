import { describe, expect, it } from 'vitest';

import { AppError } from '@os/core';

import { CHALLENGE_KEYWORDS, evaluateGuards, hostOf, type GuardInput } from './guards';

const BASE: GuardInput = {
  httpStatus: 200,
  finalUrl: 'http://127.0.0.1:9000/list',
  bodyText: '正常页面内容',
  challengeSelectorHit: null,
  allowedHosts: ['127.0.0.1'],
  loginUrlPattern: /\/login/,
};

function expectCode(error: unknown, code: string, retryable: boolean): void {
  expect(error).toBeInstanceOf(AppError);
  const appError = error as AppError;
  expect(appError.code).toBe(code);
  expect(appError.retryable).toBe(retryable);
}

describe('安全检测 guards（06 §2.3）', () => {
  it('正常页面不抛错', () => {
    expect(() => evaluateGuards(BASE)).not.toThrow();
  });

  it.each([403, 429])('HTTP %i 抛 ACCESS_RESTRICTED 且不可重试', (status) => {
    try {
      evaluateGuards({ ...BASE, httpStatus: status });
      throw new Error('应当抛错');
    } catch (error) {
      expectCode(error, 'ACCESS_RESTRICTED', false);
    }
  });

  it.each([500, 502, 503])('HTTP %i 抛 SOURCE_UNAVAILABLE 且可重试', (status) => {
    try {
      evaluateGuards({ ...BASE, httpStatus: status });
      throw new Error('应当抛错');
    } catch (error) {
      expectCode(error, 'SOURCE_UNAVAILABLE', true);
    }
  });

  it.each(CHALLENGE_KEYWORDS)('页面文本含"%s"时抛 CHALLENGE_DETECTED 且不可重试', (keyword) => {
    try {
      evaluateGuards({ ...BASE, bodyText: `请完成${keyword}后继续` });
      throw new Error('应当抛错');
    } catch (error) {
      expectCode(error, 'CHALLENGE_DETECTED', false);
    }
  });

  it('“获取验证码”按钮文本不触发误报（T-17：zbj 需求大厅的短信按钮）', () => {
    const bodyText = '获取验证码 立即发布任务 网站定制开发';
    expect(() => evaluateGuards({ ...BASE, bodyText })).not.toThrow();
  });

  it('“发送验证码”按钮文本不触发误报', () => {
    const bodyText = '输入手机号 发送验证码 提交需求';
    expect(() => evaluateGuards({ ...BASE, bodyText })).not.toThrow();
  });

  it('“请输入验证码”仍触发 CHALLENGE_DETECTED', () => {
    try {
      evaluateGuards({ ...BASE, bodyText: '请输入验证码完成安全校验' });
      throw new Error('应当抛错');
    } catch (error) {
      expectCode(error, 'CHALLENGE_DETECTED', false);
    }
  });

  it('challengeSelectors 命中时抛 CHALLENGE_DETECTED', () => {
    try {
      evaluateGuards({ ...BASE, challengeSelectorHit: '.captcha-box' });
      throw new Error('应当抛错');
    } catch (error) {
      expectCode(error, 'CHALLENGE_DETECTED', false);
    }
  });

  it('当前 URL 匹配 loginUrlPattern 时抛 SESSION_EXPIRED', () => {
    try {
      evaluateGuards({ ...BASE, finalUrl: 'http://127.0.0.1:9000/login?back=/list' });
      throw new Error('应当抛错');
    } catch (error) {
      expectCode(error, 'SESSION_EXPIRED', false);
    }
  });

  it('最终 URL 的 host 不在 allowedHosts 时抛 UNEXPECTED_REDIRECT', () => {
    try {
      evaluateGuards({ ...BASE, finalUrl: 'https://other.example.com/list' });
      throw new Error('应当抛错');
    } catch (error) {
      expectCode(error, 'UNEXPECTED_REDIRECT', false);
    }
  });

  it('错误信息包含状态码与非预期域名（不含敏感信息）', () => {
    const error = (() => {
      try {
        evaluateGuards({ ...BASE, httpStatus: 403 });
        return null;
      } catch (e) {
        return e as AppError;
      }
    })();
    expect(error?.message).toContain('403');

    const redirect = (() => {
      try {
        evaluateGuards({ ...BASE, finalUrl: 'https://other.example.com/x' });
        return null;
      } catch (e) {
        return e as AppError;
      }
    })();
    expect(redirect?.message).toContain('other.example.com');
  });

  it('判定顺序：403 优先于登录页匹配', () => {
    try {
      evaluateGuards({ ...BASE, httpStatus: 403, finalUrl: 'http://127.0.0.1:9000/login' });
      throw new Error('应当抛错');
    } catch (error) {
      expectCode(error, 'ACCESS_RESTRICTED', false);
    }
  });

  it('hostOf 提取主机名，端口与路径不参与比较', () => {
    expect(hostOf('http://127.0.0.1:9000/list?a=1')).toBe('127.0.0.1');
    expect(hostOf('https://example.com')).toBe('example.com');
  });
});
