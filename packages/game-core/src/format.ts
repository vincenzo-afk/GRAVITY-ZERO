export function formatTime(t: number): string {
  if (!Number.isFinite(t) || t < 0) return '-:--.---';
  const ms = Math.round(t * 1000);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
export function ordinal(n: number): string {
  const t = n % 100;
  if (t > 10 && t < 14) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}
