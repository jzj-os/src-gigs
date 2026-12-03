import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AnalysisStatus, Category, OpportunityStatus, Recommendation } from '@os/shared';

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
  readonly tags: readonly string[];
  readonly latestAiCoverage: number | null;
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
    // 07 §3.1：{ forceCategory? }，needs_review 时选择分类后分析（08 §3.3）
    mutationFn: (input: { id: string; forceCategory?: 'development' | 'automation' }) =>
      api(`/opportunities/${input.id}/analyze`, {
        method: 'POST',
        body: JSON.stringify(
          input.forceCategory === undefined ? {} : { forceCategory: input.forceCategory },
        ),
      }),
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

export interface AnalysisSummaryDTO {
  readonly id: string;
  readonly type: string;
  readonly status: string;
  readonly modelId: string;
  readonly skillVersion: string;
  readonly promptHash: string;
  readonly attempts: number;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly costUsd: number | null;
  readonly durationMs: number | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly createdAt: string;
}

export interface DecisionDTO {
  readonly id: string;
  readonly fromStatus: string;
  readonly toStatus: string;
  readonly reason: string | null;
  readonly notes: string | null;
  readonly actor: string;
  readonly createdAt: string;
}

export interface ExecutionDTO {
  readonly id: string;
  readonly contractCents: number | null;
  readonly platformFeeCents: number;
  readonly toolCostCents: number;
  readonly otherCostCents: number;
  readonly actualHours: number | null;
  readonly deliveryStatus: string;
  readonly reviewNotes: string | null;
  readonly updatedAt: string;
  readonly actualNetCents: number;
  readonly actualHourlyCents: number | null;
  readonly hoursDeviation: number | null;
}

export interface DuplicateOfDTO {
  readonly id: string;
  readonly title: string;
  readonly sourceCode: string;
}

export interface OpportunityFieldsDTO {
  readonly id: string;
  readonly sourceCode: string;
  readonly sourceUrl: string | null;
  readonly title: string;
  readonly description: string;
  readonly detailText: string | null;
  readonly budgetMinCents: number | null;
  readonly budgetMaxCents: number | null;
  readonly budgetText: string | null;
  readonly durationDays: number | null;
  readonly publishedAt: string | null;
  readonly deadlineAt: string | null;
  readonly tags: readonly string[];
  readonly userEditedFields: readonly string[];
  readonly category: string;
  readonly categoryByUser: boolean;
  readonly prefilterReason: string | null;
  readonly status: OpportunityStatus;
  readonly analysisStatus: AnalysisStatus;
  readonly analysisError: string | null;
  readonly latestScore: number | null;
  readonly latestRecommendation: string | null;
  readonly latestHourlyCents: number | null;
  readonly contentChanged: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface LatestAnalysisDTO {
  readonly analysis: AnalysisSummaryDTO & { readonly result: unknown };
  readonly score: {
    readonly id: string;
    readonly totalScore: number;
    readonly confidence: number;
    readonly recommendation: string;
    readonly breakdown: unknown;
    readonly economics: unknown;
    readonly scoringVersion: string;
    readonly createdAt: string;
  };
}

export interface OpportunityDetailDTO {
  readonly opportunity: OpportunityFieldsDTO;
  readonly latestAnalysis: LatestAnalysisDTO | null;
  readonly analyses: readonly AnalysisSummaryDTO[];
  readonly duplicateOf: DuplicateOfDTO | null;
  readonly decisions: readonly DecisionDTO[];
  readonly execution: ExecutionDTO | null;
}

// 08-web.md §3.3：analysisStatus 为 queued/running 时每 3 秒重新请求详情
const ANALYSIS_POLL_MS = 3000;

export function useOpportunity(id: string) {
  return useQuery({
    queryKey: ['opportunity', id],
    queryFn: () => api<OpportunityDetailDTO>(`/opportunities/${id}`),
    enabled: id !== '',
    refetchInterval: (query) => {
      const status = query.state.data?.opportunity.analysisStatus;
      return status === 'queued' || status === 'running' ? ANALYSIS_POLL_MS : false;
    },
  });
}

export function useUpdateOpportunity(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      api(`/opportunities/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['opportunity', id] });
      void queryClient.invalidateQueries({ queryKey: ['opportunities'] });
    },
  });
}

export function useUpsertExecution(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (record: Record<string, unknown>) =>
      api(`/opportunities/${id}/execution`, { method: 'PUT', body: JSON.stringify(record) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['opportunity', id] });
    },
  });
}

// 07 §3.1：POST /opportunities；url 422 时由调用方切到文本 Tab
export function useCreateOpportunity() {
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ id: string }>('/opportunities', { method: 'POST', body: JSON.stringify(body) }),
  });
}

// 来源漏斗统计（用户需求 2026-12-03）：原始抓到/保留/淘汰
export interface FunnelStatsDTO {
  total: number;
  kept: number;
  rejected: number;
}

export function useFunnelStats(source: string | null) {
  return useQuery({
    queryKey: ['funnel-stats', source],
    queryFn: async (): Promise<FunnelStatsDTO> => {
      const query = source === null ? '' : `?source=${encodeURIComponent(source)}`;
      const data = await api<FunnelStatsDTO>(`/opportunities/funnel-stats${query}`);
      return data;
    },
    staleTime: 30_000,
  });
}
