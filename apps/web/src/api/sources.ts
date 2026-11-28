import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SourceConfig } from '@os/shared';

import { api } from './client';

// 08-web.md §3.5：来源管理。时间字段在 JSON 中为 ISO 字符串。
export interface RecentCollectionTaskDTO {
  readonly id: string;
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

export interface SourceWithTasksDTO {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly scheduleEnabled: boolean;
  readonly sessionStatus: 'unknown' | 'logged_in' | 'logged_out' | 'challenge';
  readonly pausedReason: string | null;
  readonly consecutiveFailures: number;
  readonly lastCollectedAt: string | null;
  readonly config: SourceConfig;
  readonly recentTasks: readonly RecentCollectionTaskDTO[];
}

export function useSources() {
  return useQuery({
    queryKey: ['sources'],
    queryFn: () => api<SourceWithTasksDTO[]>('/sources'),
  });
}

export function usePatchSource() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      code: string;
      patch: { enabled?: boolean; scheduleEnabled?: boolean; config?: SourceConfig };
    }) =>
      api<SourceWithTasksDTO>(`/sources/${input.code}`, {
        method: 'PATCH',
        body: JSON.stringify(input.patch),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sources'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useCollectSource() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      api<{ queued: boolean }>(`/sources/${code}/collect`, { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sources'] });
      void queryClient.invalidateQueries({ queryKey: ['collection-tasks'] });
    },
  });
}

export function useResumeSource() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => api(`/sources/${code}/resume`, { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sources'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
