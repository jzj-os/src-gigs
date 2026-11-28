// 08-web.md §3.7：技能/关键词等标签输入——输入后回车添加，点 × 移除
export function TagInput({
  tags,
  onChange,
  ariaLabel,
}: {
  tags: readonly string[];
  onChange: (tags: readonly string[]) => void;
  ariaLabel: string;
}): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-1 rounded border border-neutral-300 p-1.5">
      {tags.map((tag) => (
        <span
          key={tag}
          className="flex items-center gap-1 rounded bg-neutral-100 px-2 py-0.5 text-sm"
        >
          {tag}
          <button
            type="button"
            aria-label={`移除 ${tag}`}
            onClick={() => onChange(tags.filter((t) => t !== tag))}
            className="text-neutral-500 hover:text-neutral-800"
          >
            ×
          </button>
        </span>
      ))}
      <input
        aria-label={ariaLabel}
        placeholder="输入后回车添加"
        className="min-w-24 flex-1 px-1 py-0.5 text-sm outline-none"
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const value = e.currentTarget.value.trim();
          if (value === '' || tags.includes(value)) return;
          onChange([...tags, value]);
          e.currentTarget.value = '';
        }}
      />
    </div>
  );
}
