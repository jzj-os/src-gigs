import { useMutation } from '@tanstack/react-query';
import { NavLink, Outlet, useNavigate } from 'react-router';

import { api } from '../api/client';
import { GlobalAlertBar } from '../components/GlobalAlertBar';

// 08-web.md §2：左侧固定导航（宽屏）+ 顶部全局提示条
const NAV_ITEMS = [
  { to: '/', label: 'Dashboard' },
  { to: '/analytics', label: '收益统计' },
  { to: '/opportunities', label: '商机' },
  { to: '/sources', label: '来源管理' },
  { to: '/tasks', label: '任务中心' },
  { to: '/settings', label: '设置' },
] as const;

export function AppLayout(): React.JSX.Element {
  const navigate = useNavigate();
  const logout = useMutation({
    mutationFn: () => api('/auth/logout', { method: 'POST' }),
    onSuccess: () => navigate('/login', { replace: true }),
  });

  return (
    <div className="flex min-h-screen flex-col">
      <GlobalAlertBar />
      <div className="flex flex-1">
        <nav className="flex w-48 shrink-0 flex-col border-r border-neutral-200 bg-white">
          <div className="px-4 py-4 text-lg font-semibold">Order Scout</div>
          <ul className="flex-1 space-y-1 px-2">
            {NAV_ITEMS.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `block rounded px-3 py-2 text-sm ${
                      isActive
                        ? 'bg-blue-50 text-blue-700'
                        : 'text-neutral-700 hover:bg-neutral-100'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
            className="m-2 rounded px-3 py-2 text-left text-sm text-neutral-500 hover:bg-neutral-100"
          >
            退出登录
          </button>
        </nav>
        <main className="min-w-0 flex-1 p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
