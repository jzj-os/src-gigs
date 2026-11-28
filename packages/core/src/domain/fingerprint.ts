// 03-domain.md §3.2：指纹。对空白、标点、大小写差异不敏感。
import { createHash } from 'node:crypto';

export function fingerprint(title: string, description: string): string {
  const norm = (s: string): string =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}]+/gu, '');
  return sha256(`${norm(title)}|${norm(description).slice(0, 300)}`);
}

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}
