// 07-api.md §4：Webhook 签名与验签。
// 签名格式：v1=<hex(hmac_sha256(secret, `${timestamp}.${body}`))>。
// 接收方规则（docs/WEBHOOK.md）：时间戳与当前时间相差不超过 300 秒；
// 用常量时间比较签名；按 eventId 去重（由接收方实现）。
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_TOLERANCE_SECONDS = 300;

const SIGNATURE_PREFIX = 'v1=';
const HEX_LENGTH = 64;

export type VerifyHeaders = Readonly<Record<string, string | undefined | string[]>>;

export function sign(secret: string, timestamp: number, body: string): string {
  const mac = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `${SIGNATURE_PREFIX}${mac}`;
}

function headerString(headers: VerifyHeaders, name: string): string | undefined {
  const value = headers[name];
  return typeof value === 'string' ? value : undefined;
}

function isHex(value: string, length: number): boolean {
  return value.length === length && /^[0-9a-f]+$/.test(value);
}

/** 常量时间比较两个等长十六进制串；长度不同直接不等 */
function equalHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

/**
 * 验签：时间戳在容差内（含边界）、签名格式合法且常量时间比较一致时为 true。
 * 头缺失或格式非法时返回 false，不抛异常。
 */
export function verify(
  secret: string,
  headers: VerifyHeaders,
  body: string,
  now: Date = new Date(),
): boolean {
  const timestampText = headerString(headers, 'x-orderscout-timestamp');
  const signature = headerString(headers, 'x-orderscout-signature');
  if (timestampText === undefined || signature === undefined) return false;

  const timestamp = Number(timestampText);
  if (!Number.isInteger(timestamp) || timestamp < 0) return false;

  const ageSeconds = Math.floor(now.getTime() / 1000) - timestamp;
  if (Math.abs(ageSeconds) > SIGNATURE_TOLERANCE_SECONDS) return false;

  if (!signature.startsWith(SIGNATURE_PREFIX)) return false;
  const mac = signature.slice(SIGNATURE_PREFIX.length);
  if (!isHex(mac, HEX_LENGTH)) return false;

  return equalHex(mac, sign(secret, timestamp, body).slice(SIGNATURE_PREFIX.length));
}
