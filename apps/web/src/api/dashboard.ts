import { useQuery } from '@tanstack/react-query';

import { api } from './client';
import type { OpportunityListItemDTO } from './opportunities';

// 08-web.md §2/§3.1：顶部提示条与 Dashboard 每 60 秒自动刷新
export const DASHBOARD_REFRESH_MS = 60_000;

export interface DashboardSourceDTO {
  code: string;
  name: string;
  enabled: boolean;
  sessionStatus: 'unknown' | 'logged_in' | 'logged_out' | 'challenge';
  pausedReason: string | null;
  lastCollectedAt: string | null;
}

export interface DashboardAlertsDTO {
  workerDown: boolean;
  llmBudgetExceeded: boolean;
  webhookNotConfigured: boolean;
  pausedSources: { code: string; name: string; pausedReason: string }[];
}

export interface DashboardCountsDTO {
  todayNew: number;
  pendingAnalysis: number;
  needsReview: number;
  qualified: number;
  following: number;
  expiringSoon: number;
}

export interface DashboardDataDTO {
  counts: DashboardCountsDTO;
  alerts: DashboardAlertsDTO;
  llmCostTodayUsd: number;
  llmBudgetUsd: number;
  sources: DashboardSourceDTO[];
  top: OpportunityListItemDTO[];
}

export function useDashboard() {
  return useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<DashboardDataDTO>('/dashboard'),
    refetchInterval: DASHBOARD_REFRESH_MS,
  });
}
