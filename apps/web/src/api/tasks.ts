import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, apiWithMeta } from './client';

// 08-web.md §3.6：任务中心。有运行中记录时每 5 秒轮询。
export const TASKS_POLL_MS = 5_000;

export interface CollectionTaskItemDTO {
  readonly id: string;
  readonly sourceCode: string;
  readonly sourceName: string;
  readonly trigger: string;
  readonly status: string;
  readonly itemsFound: number;
  readonly itemsCreated: number;
  readonly itemsUpdated: number;
  readonly itemsSkipped: number;
  readonly detailFailed: number;
  readonly pagesVisited: number;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly startedAt: string;
  readonly finishedAt: string | null;
}

export interface AnalysisItemDTO {
  readonly id: string;
  readonly opportunityId: string;
  readonly opportunityTitle: string;
  readonly type: string;
  readonly status: string;
  readonly attempts: number;
  readonly costUsd: number | null;
  readonly durationMs: number | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly createdAt: string;
}

export interface OutboxEventItemDTO {
  readonly id: string;
  readonly eventType: string;
  readonly opportunityId: string | null;
  readonly opportunityTitle: string | null;
  readonly status: string;
  readonly attempts: number;
  readonly nextRetryAt: string | null;
  readonly lastError: string | null;
  readonly occurredAt: string;
}

interface ListResult<T> {
  readonly items: readonly T[];
  readonly total: number;
}

async function fetchList<T>(path: string, query: Record<string, unknown>): Promise<ListResult<T>> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const { data, meta } = await apiWithMeta<T[]>(`${path}?${params.toString()}`);
  return { items: data, total: meta?.total ?? data.length };
}

// 任一条记录仍在运行/待处理时启用 5 秒轮询（08 §3.6）
interface HasStatus {
  readonly status: string;
}

function runningPoll(query: {
  state?: { data?: { items?: readonly HasStatus[] } | undefined };
}): number | false {
  const items = query.state?.data?.items ?? [];
  const active = items.some((item) => item.status === 'running' || item.status === 'pending');
  return active ? TASKS_POLL_MS : false;
}

export interface TaskListFilters {
  readonly page: number;
}

export function useCollectionTasks(filters: {
  sourceCode?: string;
  status?: string;
  page: number;
}) {
  return useQuery({
    queryKey: ['collection-tasks', filters],
    queryFn: () => fetchList<CollectionTaskItemDTO>('/collection-tasks', filters),
    refetchInterval: runningPoll,
  });
}

export function useAnalyses(filters: { status?: string; page: number }) {
  return useQuery({
    queryKey: ['analyses', filters],
    queryFn: () => fetchList<AnalysisItemDTO>('/analyses', filters),
    refetchInterval: runningPoll,
  });
}

export function useOutboxEvents(filters: { status?: string; page: number }) {
  return useQuery({
    queryKey: ['outbox-events', filters],
    queryFn: () => fetchList<OutboxEventItemDTO>('/outbox-events', filters),
    refetchInterval: runningPoll,
  });
}

export function useRetryOutboxEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<{ retried: boolean }>(`/outbox-events/${id}/retry`, { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['outbox-events'] });
    },
  });
}
