import { Navigate, Route, Routes } from 'react-router';

import { LoginPage } from './features/auth/LoginPage';
import { AnalyticsPage } from './features/analytics/AnalyticsPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { OpportunityListPage } from './features/opportunities/OpportunityListPage';
import { NewOpportunityPage } from './features/opportunities/NewOpportunityPage';
import { OpportunityDetailPage } from './features/opportunities/detail/OpportunityDetailPage';
import { AdminPage } from './features/admin/AdminPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { AppLayout } from './layouts/AppLayout';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { RequireAuth } from './pages/RequireAuth';

// 08-web.md §2：路由表。来源/任务/设置在 T-18 落地，手动录入与详情在 T-16 落地。
export function AppRoutes(): React.JSX.Element {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/opportunities" element={<OpportunityListPage />} />
          <Route path="/opportunities/new" element={<NewOpportunityPage />} />
          <Route path="/opportunities/:id" element={<OpportunityDetailPage />} />
          <Route path="/admin" element={<AdminPage />} />
          {/* 旧链接保留可用：重定向到后台管理对应子 tab */}
          <Route path="/sources" element={<Navigate to="/admin?tab=sources" replace />} />
          <Route path="/tasks" element={<Navigate to="/admin?tab=tasks" replace />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route
            path="*"
            element={<PlaceholderPage title="页面未实现" hint="该页面将在后续任务中提供" />}
          />
        </Route>
      </Route>
    </Routes>
  );
}
