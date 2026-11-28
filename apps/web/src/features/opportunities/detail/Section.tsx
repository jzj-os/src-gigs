import { useState } from 'react';

// 08-web.md §3.3 左栏：分区，可折叠
export function Section({
  title,
  children,
  defaultOpen = true,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-lg border border-neutral-200 bg-white">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between px-4 py-2 text-left text-sm font-semibold"
      >
        {title}
        <span className="text-neutral-400">{open ? '收起 ▴' : '展开 ▾'}</span>
      </button>
      {open && <div className="border-t border-neutral-100 px-4 py-3 text-sm">{children}</div>}
    </section>
  );
}
