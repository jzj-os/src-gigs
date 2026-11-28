import type { SourceAdapter } from './types';

// 06-collector.md §3（T-12 任务说明）：Adapter 注册表，按 sourceCode 查找。
// 真实平台 Adapter 在 T-13/T-17 加入；manual 无 adapter。
const REGISTRY = new Map<string, SourceAdapter>();

export function registerAdapter(adapter: SourceAdapter): void {
  REGISTRY.set(adapter.sourceCode, adapter);
}

export function getAdapter(sourceCode: 'manual' | (string & {})): SourceAdapter | null {
  return REGISTRY.get(sourceCode) ?? null;
}

/** 仅供测试：清空注册表 */
export function resetAdapters(): void {
  REGISTRY.clear();
}
