import { useSources } from '../../api/sources';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/EmptyState';
import { SourceCard } from './SourceCard';

// 08-web.md §3.5：来源管理页
export function SourcesPage(): React.JSX.Element {
  const sources = useSources();

  if (sources.isPending) return <SkeletonRows rows={3} />;
  if (sources.isError) {
    return <ErrorState message={sources.error.message} onRetry={() => void sources.refetch()} />;
  }

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-semibold">来源管理</h1>
      {(sources.data ?? []).map((source) => (
        <SourceCard key={source.code} source={source} />
      ))}
      {(sources.data ?? []).length === 0 && (
        <EmptyState hint="没有来源。运行 pnpm cli seed 初始化。" />
      )}
    </div>
  );
}
