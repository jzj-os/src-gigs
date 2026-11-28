import { Route, Routes } from 'react-router';

import { LoginPage } from './features/auth/LoginPage';
import { AppLayout } from './layouts/AppLayout';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { RequireAuth } from './pages/RequireAuth';

// 08-web.md §2：路由表。各页面在 T-15/T-16/T-18 落地。
export function AppRoutes(): React.JSX.Element {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route
            path="/"
            element={
              <PlaceholderPage
                title="Dashboard"
                hint="将在 T-15 实现：指标卡、Top 5、来源状态、LLM 成本"
              />
            }
          />
          <Route
            path="*"
            element={<PlaceholderPage title="页面未实现" hint="该页面将在后续任务中提供" />}
          />
        </Route>
      </Route>
    </Routes>
  );
}
