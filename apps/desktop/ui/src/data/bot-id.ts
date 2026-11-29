/* How a bot's id (its profile's name, never shown) is made from the name it was given (owner test 1, 14: "Night shift" stays the bot's
   name; its id is night-shift): accents dropped, lower case, a space or an underscore a hyphen, then letters, digits and single hyphens
   only, at most 32 long, never starting or ending with a hyphen. One rule for the providers that create the bot. */
export const BOT_ID_MAX = 32;
export function botIdBase(name: string): string {
  const s = String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, BOT_ID_MAX).replace(/-+$/, '');
  return s || 'bot';
}
/** `base` with the lowest number from 2 that `inUse` does not know ("nova-2") */
export function numbered(base: string, inUse: (name: string) => boolean): string {
  let n = 2;
  while (inUse(base + '-' + n)) n++;
  return base + '-' + n;
}
