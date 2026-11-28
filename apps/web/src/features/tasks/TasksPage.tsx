import { useState } from 'react';

import { CollectionTab } from './CollectionTab';
import { AnalysesTab } from './AnalysesTab';
import { OutboxTab } from './OutboxTab';

const TABS = [
  { key: 'collection', label: '采集' },
  { key: 'analyses', label: '分析' },
  { key: 'outbox', label: '通知' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

// 08-web.md §3.6：任务中心——三个 Tab，状态筛选，有运行中记录时每 5 秒刷新
export function TasksPage(): React.JSX.Element {
  const [tab, setTab] = useState<TabKey>('collection');

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-semibold">任务中心</h1>
      <div className="flex gap-1 border-b border-neutral-200">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`rounded-t px-3 py-1.5 text-sm ${
              tab === item.key
                ? 'border border-b-0 border-neutral-200 bg-white font-medium text-blue-700'
                : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === 'collection' && <CollectionTab />}
      {tab === 'analyses' && <AnalysesTab />}
      {tab === 'outbox' && <OutboxTab />}
    </div>
  );
}
