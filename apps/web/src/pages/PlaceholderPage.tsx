// 各页面在后续任务（T-15 起）落地前的占位
export function PlaceholderPage({
  title,
  hint,
}: {
  title: string;
  hint: string;
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-sm text-neutral-500">{hint}</p>
    </div>
  );
}
