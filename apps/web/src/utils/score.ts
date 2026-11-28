// 08-web.md §3.2：分数徽章配色
const BADGE_BY_BAND = [
  { min: 80, className: 'bg-green-100 text-green-700' },
  { min: 65, className: 'bg-blue-100 text-blue-700' },
  { min: 50, className: 'bg-yellow-100 text-yellow-700' },
  { min: 0, className: 'bg-neutral-100 text-neutral-600' },
] as const;

export function scoreBadgeClass(score: number): string {
  const band =
    BADGE_BY_BAND.find((band) => score >= band.min) ?? BADGE_BY_BAND[BADGE_BY_BAND.length - 1];
  return band === undefined ? 'bg-neutral-100 text-neutral-600' : band.className;
}
