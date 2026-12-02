import { useSearchParams } from 'react-router';

import { SourcesPage } from '../sources/SourcesPage';
import { TasksPage } from '../tasks/TasksPage';

// 后台管理：来源管理 + 任务中心合并为一页，子 tab 用 query param 控制
// （/admin?tab=sources|tasks），旧 /sources、/tasks 路由重定向到这里。
const ADMIN_TABS = [
  { key: 'sources', label: '来源管理' },
  { key: 'tasks', label: '任务中心' },
] as const;

type AdminTab = (typeof ADMIN_TABS)[number]['key'];

function parseTab(raw: string | null): AdminTab {
  return raw === 'tasks' ? 'tasks' : 'sources';
}

export function AdminPage(): React.JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseTab(searchParams.get('tab'));

  function switchTab(next: AdminTab): void {
    // 默认 tab 不带参数，保持 URL 干净
    setSearchParams(next === 'sources' ? {} : { tab: next }, { replace: true });
  }

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-semibold">后台管理</h1>
      <div className="flex gap-1 border-b border-neutral-200">
        {ADMIN_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => switchTab(item.key)}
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
      {tab === 'sources' ? <SourcesPage /> : <TasksPage />}
    </div>
  );
}
