import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AnalysisStatus,
  Category,
  OpportunityStatus,
  Recommendation,
} from '@os/shared';

import { api, apiWithMeta } from './client';

// 08-web.md §1：每个资源一个 hooks 文件。时间字段在 JSON 中为 ISO 字符串。

export interface OpportunityListItemDTO {
  readonly id: string;
  readonly title: string;
  readonly sourceCode: string;
  readonly sourceUrl: string | null;
  readonly category: Category | null;
  readonly status: OpportunityStatus;
  readonly analysisStatus: AnalysisStatus;
  readonly budgetMinCents: number | null;
  readonly budgetMaxCents: number | null;
  readonly budgetText: string | null;
  readonly publishedAt: string | null;
  readonly deadlineAt: string | null;
  readonly latestScore: number | null;
  readonly latestRecommendation: Recommendation | null;
  readonly latestHourlyCents: number | null;
  readonly prefilterReason: string | null;
  readonly contentChanged: boolean;
  readonly createdAt: string;
}

export interface OpportunityListResultDTO {
  readonly items: readonly OpportunityListItemDTO[];
  readonly total: number;
}

function listItemQuery(filters: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, String(item));
    } else {
      params.set(key, String(value));
    }
  }
  return params.toString();
}

export function useOpportunities(filters: Record<string, unknown>) {
  return useQuery({
    queryKey: ['opportunities', filters],
    queryFn: async (): Promise<OpportunityListResultDTO> => {
      const { data, meta } = await apiWithMeta<OpportunityListItemDTO[]>(
        `/opportunities?${listItemQuery(filters)}`,
      );
      return { items: data, total: meta?.total ?? data.length };
    },
  });
}

export function useAnalyzeOpportunity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api(`/opportunities/${id}/analyze`, { method: 'POST', body: '{}' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      void queryClient.invalidateQueries({ queryKey: ['opportunity'] });
    },
  });
}

export function useChangeStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      to: OpportunityStatus;
      reason?: string;
      notes?: string;
    }) =>
      api(`/opportunities/${input.id}/status`, {
        method: 'POST',
        body: JSON.stringify({
          to: input.to,
          reason: input.reason,
          notes: input.notes,
        }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      void queryClient.invalidateQueries({ queryKey: ['opportunity'] });
    },
  });
}

// 08-web.md §3.3：分析中（queued/running）详情页每 3 秒轮询
export function useOpportunity(id: string) {
  return useQuery({
    queryKey: ['opportunity', id],
    queryFn: () => api<unknown>(`/opportunities/${id}`),
    enabled: id !== '',
  });
}
