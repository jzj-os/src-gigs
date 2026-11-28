import { Link } from 'react-router';

import type { OpportunityDetailDTO } from '../../../api/opportunities';
import { sourceLabel } from '../../../utils/labels';

// 08-web.md §3.3 右栏：来源链接与重复提示。
// 设计未覆盖："不是重复"按钮无对应 API（07 未定义），本任务只展示提示。
export function SourceAndDuplicate({
  opportunity,
  duplicateOf,
}: {
  opportunity: OpportunityDetailDTO['opportunity'];
  duplicateOf: OpportunityDetailDTO['duplicateOf'];
}): React.JSX.Element {
  return (
    <div className="space-y-2 rounded-lg border border-neutral-200 bg-white p-4 text-sm">
      <div className="flex items-center gap-2">
        <span className="text-neutral-500">来源：</span>
        <span>{sourceLabel(opportunity.sourceCode)}</span>
        {opportunity.sourceUrl !== null && (
          <a
            href={opportunity.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="truncate text-blue-600 underline"
          >
            打开原帖
          </a>
        )}
      </div>
      {duplicateOf !== null && (
        <div className="rounded bg-yellow-50 p-2 text-xs text-yellow-800">
          疑似与{' '}
          <Link to={`/opportunities/${duplicateOf.id}`} className="underline">
            {duplicateOf.title}
          </Link>{' '}
          重复（{sourceLabel(duplicateOf.sourceCode)}）
        </div>
      )}
    </div>
  );
}
