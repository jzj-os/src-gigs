import { useState } from 'react';

// 08-web.md §3.5：未登录或暂停时显示 CLI 登录指引（带复制按钮）
export function LoginGuide({ code }: { code: string }): React.JSX.Element {
  const command = `pnpm cli source:login ${code}`;
  const [copied, setCopied] = useState(false);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm text-yellow-900">
      <span>
        在运行 worker 的电脑上执行：<code className="rounded bg-yellow-100 px-1">{command}</code>
      </span>
      <button
        type="button"
        onClick={() => void copy()}
        className="rounded border border-yellow-400 px-2 py-0.5 text-xs hover:bg-yellow-100"
      >
        {copied ? '已复制' : '复制'}
      </button>
    </div>
  );
}
