import fs from 'node:fs';
import path from 'node:path';

import { AppError } from '@os/core';
import { ADAPTER_NOT_FOUND, getAdapter, type BrowserManager } from '@os/collectors';

import { sanitizeForFixture } from './sanitize';

// 06-collector.md §7：source:capture。
// headed 打开 url，用户确认页面加载完整后按回车，保存脱敏后的 HTML
// 到 <outputDir>/<code>/<timestamp>.html。
const FILENAME_TIME = 'YYYYMMDD-HHmmss';

export interface SourceCaptureDeps {
  readonly manager: BrowserManager;
  /** fixtures 根目录 */
  readonly outputDir: string;
}

export interface SourceCaptureOptions {
  readonly headed?: boolean;
  readonly waitForConfirm?: () => Promise<void>;
  readonly now?: () => Date;
}

export async function runSourceCapture(
  deps: SourceCaptureDeps,
  sourceCode: string,
  url: string,
  options: SourceCaptureOptions = {},
): Promise<string> {
  const adapter = getAdapter(sourceCode);
  if (adapter === null) {
    throw new AppError(ADAPTER_NOT_FOUND, `来源没有可用的采集适配器：${sourceCode}`);
  }
  const waitForConfirm = options.waitForConfirm ?? (async () => undefined);
  const now = options.now ?? (() => new Date());
  const { html } = await deps.manager.withContext(
    sourceCode,
    { headed: options.headed ?? true },
    (ctx) => ctx.fetchHtml(url),
  );
  await waitForConfirm();

  const dir = path.join(deps.outputDir, sourceCode);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, `${formatTimestamp(now())}.html`);
  fs.writeFileSync(filePath, sanitizeForFixture(html), { mode: 0o600 });
  return filePath;
}

function formatTimestamp(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const h = pad(date.getHours());
  const min = pad(date.getMinutes());
  const s = pad(date.getSeconds());
  return FILENAME_TIME.replace('YYYY', String(y))
    .replace('MM', m)
    .replace('DD', d)
    .replace('HH', h)
    .replace('mm', min)
    .replace('ss', s);
}
