export const BOT_ID_MAX = 32;
export function botIdBase(name: string): string {
  const s = String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, BOT_ID_MAX).replace(/-+$/, '');
  return s || 'bot';
}
export function numbered(base: string, inUse: (name: string) => boolean): string {
  let n = 2;
  while (inUse(base + '-' + n)) n++;
  return base + '-' + n;
}
