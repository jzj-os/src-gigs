import { useState } from 'react';

import type { Preference } from '@os/shared';

// 个人画像：自由文本自述（preference.profileText，最长 2000 字），
// 分析商机时整体注入 Prompt 让 LLM 带着背景评估。
const PROFILE_TEXT_MAX = 2000;

export function ProfileForm({
  preference,
  onSave,
  saving,
}: {
  preference: Preference;
  onSave: (preference: Preference) => void;
  saving: boolean;
}): React.JSX.Element {
  const [text, setText] = useState(preference.profileText);

  function handleSubmit(e: React.FormEvent): void {
    e.preventDefault();
    // 整体提交偏好，其余字段原样保留
    onSave({ ...preference, profileText: text });
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-lg border border-neutral-200 bg-white p-4"
    >
      <h2 className="text-base font-semibold">个人画像</h2>
      <p className="text-sm text-neutral-500">
        描述你的技能背景、工作经历与接单偏好。分析每个商机时会整体提供给 AI 参考。
      </p>
      <textarea
        rows={10}
        value={text}
        maxLength={PROFILE_TEXT_MAX}
        onChange={(e) => setText(e.target.value)}
        placeholder="例如：十年后端开发经验，擅长 Python 爬虫与数据自动化，希望远程兼职，单周可投入 10 小时……"
        className="w-full rounded border border-neutral-300 p-2 text-sm"
      />
      <div className="flex items-center justify-between">
        <span className="text-xs text-neutral-400">
          {text.length} / {PROFILE_TEXT_MAX}
        </span>
        <button
          type="submit"
          disabled={saving}
          className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
        >
          保存
        </button>
      </div>
    </form>
  );
}
