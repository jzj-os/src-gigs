import { useAnalyzeOpportunity } from '../../../api/opportunities';
import { analysisStatusLabel } from '../../../utils/labels';

// 08-web.md §3.3 右栏：分析操作。queued/running 时页面由 useOpportunity
// 每 3 秒轮询，这里显示"分析中"。
export function AnalysisActions({
  id,
  analysisStatus,
}: {
  id: string;
  analysisStatus: string;
}): React.JSX.Element {
  const analyze = useAnalyzeOpportunity();
  const analyzing = analysisStatus === 'queued' || analysisStatus === 'running';
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="mb-2 text-sm">
        <span className="text-neutral-500">分析状态：</span>
        <span>{analysisStatusLabel(analysisStatus)}</span>
      </div>
      {analyzing ? (
        <p className="text-sm text-blue-600">分析中…（自动刷新）</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => analyze.mutate({ id })}
            disabled={analyze.isPending}
            className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
          >
            重新分析
          </button>
          {analysisStatus === 'needs_review' && (
            <>
              <span className="self-center text-sm text-neutral-500">选择分类后分析：</span>
              <button
                type="button"
                onClick={() => analyze.mutate({ id, forceCategory: 'development' })}
                disabled={analyze.isPending}
                className="rounded border border-blue-300 px-2 py-1 text-xs text-blue-600 hover:bg-blue-50 disabled:opacity-50"
              >
                开发项目
              </button>
              <button
                type="button"
                onClick={() => analyze.mutate({ id, forceCategory: 'automation' })}
                disabled={analyze.isPending}
                className="rounded border border-blue-300 px-2 py-1 text-xs text-blue-600 hover:bg-blue-50 disabled:opacity-50"
              >
                自动化兼职
              </button>
            </>
          )}
        </div>
      )}
      {analyze.isError && <p className="mt-2 text-sm text-red-600">{analyze.error.message}</p>}
    </div>
  );
}
