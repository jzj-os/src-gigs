// 05-agent.md §6：从模型输出中提取 JSON。
// 1. 取最后一个 ```json 块；没有则取最后一个 ``` 块；再没有则取首个 { 到最后一个 }。
// 2. JSON.parse 失败返回 undefined（交给 schema 报错）。
// 3. 不做 eval，不做宽松 JSON 修复。

const FENCE_PATTERN = /```([^\n`]*)\n([\s\S]*?)```/g;
const JSON_FENCE_LABEL = 'json';

function parseOrNull(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

function lastFenceContent(text: string, label: string | null): string | undefined {
  const pattern = new RegExp(FENCE_PATTERN.source, FENCE_PATTERN.flags);
  let found: string | undefined;
  for (const match of text.matchAll(pattern)) {
    const info = (match[1] ?? '').trim();
    if (label === null || info === label) {
      found = match[2];
    }
  }
  return found;
}

// 首个 { 到最后一个 } 之间的内容
function braceSlice(text: string): string | undefined {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return undefined;
  }
  return text.slice(start, end + 1);
}

export function extractJson(text: string): unknown {
  const raw =
    lastFenceContent(text, JSON_FENCE_LABEL) ?? lastFenceContent(text, null) ?? braceSlice(text);
  if (raw === undefined) {
    return undefined;
  }
  return parseOrNull(raw);
}
