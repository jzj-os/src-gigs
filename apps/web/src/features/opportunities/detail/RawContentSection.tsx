import { useState } from 'react';

import type { OpportunityDetailDTO } from '../../../api/opportunities';

const COLLAPSED_LINES = 30;

// 08-web.md §3.3 左栏 2：原始需求，pre-wrap 展示，超过 30 行折叠
export function RawContentSection({
  opportunity,
}: {
  opportunity: OpportunityDetailDTO['opportunity'];
}): React.JSX.Element {
  const content = opportunity.detailText ?? opportunity.description;
  const lines = content.split('\n');
  const collapsed = lines.length > COLLAPSED_LINES;
  const [expanded, setExpanded] = useState(false);
  const visible = collapsed && !expanded ? lines.slice(0, COLLAPSED_LINES).join('\n') : content;
  return (
    <div>
      <pre className="whitespace-pre-wrap break-words font-sans text-sm text-neutral-800">
        {visible}
      </pre>
      {collapsed && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="mt-2 text-xs text-blue-600 underline"
        >
          {expanded ? '收起' : `展开全部 ${lines.length} 行`}
        </button>
      )}
    </div>
  );
}
