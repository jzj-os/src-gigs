import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router';

import { api } from '../api/client';

type AuthState = 'checking' | 'ok' | 'no';

// 08-web.md §2：路由守卫，用 /auth/me 探测登录态
export function RequireAuth(): React.JSX.Element {
  const [state, setState] = useState<AuthState>('checking');

  useEffect(() => {
    let cancelled = false;
    api('/auth/me')
      .then(() => {
        if (!cancelled) setState('ok');
      })
      .catch(() => {
        if (!cancelled) setState('no');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state === 'checking') {
    return <div className="p-6 text-neutral-500">加载中…</div>;
  }
  if (state === 'no') {
    return <Navigate to="/login" replace />;
  }
  return <Outlet />;
}
