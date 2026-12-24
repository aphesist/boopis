const SMALL = new Set(['a', 'an', 'the', 'and', 'of', 'for', 'to', 'with', 'in', 'on', 'by']);
export function monogram(name: string, fallback = ''): string {
  const words = (s: string): string[] => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  let w = words(name);
  if (!w.length) w = words(fallback.replace(/^[^:]*:/, ''));
  if (!w.length) return '?';
  const big = w.filter((x) => !SMALL.has(x.toLowerCase()));
  const use = big.length ? big : w;
  const first = (s: string): string => [...s][0] ?? '';
  return (first(use[0] ?? '') + (use.length > 1 ? first(use[1] ?? '') : '')).toUpperCase();
}

export function letters(name: string): string {
  const m = monogram(name);
  if (m.length > 1 || !name.trim()) return m;
  const rest = [...name.trim().slice(1)];
  const next = rest.find((c) => /[A-Z0-9]/.test(c)) ?? rest.find((c) => /[bcdfghjklmnpqrstvwxz]/i.test(c)) ?? '';
  return (m + next).toUpperCase();
}
