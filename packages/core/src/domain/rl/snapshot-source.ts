import fs from 'node:fs/promises';

import {
  RlSnapshotHeaderSchema,
  RlSnapshotSchema,
  type RlQueryFailureStatus,
  type RlSnapshot,
} from '@os/shared';

// 10-rl-monitor.md「只读 MCP 契约 v1」：读取并校验导出快照。
// 缺文件、无效版本、无效结构分别对应 unavailable、unsupported_version、invalid_snapshot，
// 三者都是失败，不能伪装成成功的空结果。失败信息不透传原始内容、路径或异常细节。

export type SnapshotLoad =
  | { readonly ok: true; readonly snapshot: RlSnapshot }
  | { readonly ok: false; readonly status: RlQueryFailureStatus; readonly message: string };

export const RL_MAX_SNAPSHOT_BYTES = 4 * 1024 * 1024;
const SUPPORTED_SCHEMA_VERSION = 1;

const INVALID: SnapshotLoad = {
  ok: false,
  status: 'invalid_snapshot',
  message: '快照结构与契约 v1 不符',
};

const UNAVAILABLE: SnapshotLoad = {
  ok: false,
  status: 'unavailable',
  message: '快照不可用：采集器尚未导出，或文件不可读',
};

/** 解析快照文本：先看体量与版本号，再做完整结构校验 */
export function parseSnapshotText(text: string): SnapshotLoad {
  if (text.length > RL_MAX_SNAPSHOT_BYTES) return INVALID;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return INVALID;
  }
  const header = RlSnapshotHeaderSchema.safeParse(raw);
  if (!header.success) return INVALID;
  const { schemaVersion } = header.data;
  if (typeof schemaVersion === 'number' && schemaVersion !== SUPPORTED_SCHEMA_VERSION) {
    return {
      ok: false,
      status: 'unsupported_version',
      message: `不支持的快照版本：${schemaVersion}（本工具只支持 ${SUPPORTED_SCHEMA_VERSION}）`,
    };
  }
  const parsed = RlSnapshotSchema.safeParse(raw);
  return parsed.success ? { ok: true, snapshot: parsed.data } : INVALID;
}

/** 读取快照文件；任何读取失败都归为 unavailable，不带出路径或系统错误细节 */
export async function loadSnapshotFile(filePath: string): Promise<SnapshotLoad> {
  try {
    const bytes = await fs.readFile(filePath);
    // 上限按字节计：中文内容下字符数明显少于字节数，只数字符拦不住超大文件
    if (bytes.byteLength > RL_MAX_SNAPSHOT_BYTES) return INVALID;
    return parseSnapshotText(bytes.toString('utf8'));
  } catch {
    return UNAVAILABLE;
  }
}
