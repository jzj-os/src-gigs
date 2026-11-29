import { useQuery } from '@tanstack/react-query';

import type { AnalyticsResponse, AnalyticsMetrics } from '@os/shared';

import { api } from './client';

// 08-web.md §3.8：收益统计页。时间范围切换时重新查询。
export interface AnalyticsCategoryRowDTO extends AnalyticsMetrics {
  readonly category: string;
}

export type { AnalyticsMetrics, AnalyticsResponse };

export function useAnalytics(timeRangeDays: number) {
  return useQuery({
    queryKey: ['analytics', timeRangeDays],
    queryFn: () => api<AnalyticsResponse>(`/analytics?timeRange=${timeRangeDays}`),
  });
}
