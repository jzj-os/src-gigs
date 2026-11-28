import { formatAbsoluteTime, formatRelativeTime } from '../utils/time';

// 08-web.md §1：相对时间，悬停显示绝对时间
export function RelativeTime({ date }: { date: string | Date | null }): React.JSX.Element {
  return <span title={formatAbsoluteTime(date)}>{formatRelativeTime(date)}</span>;
}
