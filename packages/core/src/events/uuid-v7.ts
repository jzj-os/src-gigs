// 事件 id：UUIDv7（按时间有序，02-data-model.md §1）。
// Prisma 7 的 prisma-client 生成器不导出 uuid(7) 函数，这里自行实现，
// 使 payload 中的 eventId 能与 outbox_events.id 在同一次 insert 中一致。
import { randomBytes } from 'node:crypto';

export function uuidv7(now: Date = new Date()): string {
  const timestampHex = now.getTime().toString(16).padStart(12, '0');
  const randomHex = randomBytes(10).toString('hex'); // 20 个十六进制字符
  const raw = timestampHex + randomHex;
  // raw[12] 为版本位（固定 7），raw[16] 为 variant 位（固定 10xx）
  const variantNibble = Number.parseInt(raw.charAt(16), 16);
  const variant = ((variantNibble & 0x3) | 0x8).toString(16);
  const versioned = `7${raw.slice(13, 16)}`;
  const varianted = `${variant}${raw.slice(17, 20)}`;
  return [
    raw.slice(0, 8),
    raw.slice(8, 12),
    versioned,
    varianted,
    raw.slice(20, 32),
  ].join('-');
}
