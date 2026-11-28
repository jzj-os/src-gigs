import { Writable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { createLogger } from './logger';

function captureStream(): { stream: Writable; output: () => string } {
  let text = '';
  const stream = new Writable({
    write(chunk, _enc, callback) {
      text += String(chunk);
      callback();
    },
  });
  return { stream, output: () => text };
}

async function endAndWait(stream: Writable): Promise<void> {
  await new Promise<void>((resolve) => stream.end(resolve));
}

describe('createLogger', () => {
  it('redact 后日志不包含 password、cookie、token、apiKey 的值', async () => {
    const { stream, output } = captureStream();
    const log = createLogger('test', { destination: stream });
    log.info(
      {
        password: 'super-secret-pass',
        cookie: 'sid=abc123',
        token: 'tok-xyz',
        apiKey: 'key-123',
        headers: { cookie: 'h-cookie', authorization: 'Bearer abc' },
        requestId: 'r-1',
      },
      'hello',
    );
    await endAndWait(stream);
    const out = output();
    expect(out).not.toContain('super-secret-pass');
    expect(out).not.toContain('sid=abc123');
    expect(out).not.toContain('tok-xyz');
    expect(out).not.toContain('key-123');
    expect(out).not.toContain('h-cookie');
    expect(out).not.toContain('Bearer abc');
  });

  it('redact 的值替换为 [Redacted]，其他字段正常输出', async () => {
    const { stream, output } = captureStream();
    const log = createLogger('test', { destination: stream });
    log.info({ token: 'tok-xyz', requestId: 'r-2', sourceCode: 'zbj' }, 'hello');
    await endAndWait(stream);
    const out = output();
    expect(out).toContain('[Redacted]');
    expect(out).toContain('r-2');
    expect(out).toContain('zbj');
  });

  it('日志带 service 字段并按给定 level 输出', async () => {
    const { stream, output } = captureStream();
    const log = createLogger('order-scout', { level: 'warn', destination: stream });
    log.info({ a: 1 }, 'suppressed');
    log.warn({ b: 2 }, 'visible');
    await endAndWait(stream);
    const out = output();
    expect(out).toContain('order-scout');
    expect(out).not.toContain('suppressed');
    expect(out).toContain('visible');
  });
});
