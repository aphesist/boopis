import { keepDetail } from '../host/errors';

const OUTCOME = /^(the |it |this )?[\w.' -]{0,40}\b(was|were) not (sent|started|made|accepted|saved|done)$/i;
export function innermost(text: string): string {
  let t = text.replace(/\s+/g, ' ').trim();
  if (!t) return t;
  for (;;) {
    const at = t.indexOf(': ');
    if (at < 0 || !OUTCOME.test(t.slice(0, at).trim())) break;
    t = t.slice(at + 2).trim();
  }
  let r = t;
  const own = r.indexOf(': ');
  if (own > 0) r = r.slice(0, own);
  const dot = r.search(/\.\s/);
  if (dot > 0) r = r.slice(0, dot);
  r = r.replace(/[\s.:;,]+$/, '');
  return (/^[a-z][a-z']*(\s|$)/.test(r) && !/^boopis/.test(r) ? r.charAt(0).toUpperCase() + r.slice(1) : r) + '.';
}

export function reasonOf(e: unknown, code = 'hx.ui.failed'): string {
  const text = e instanceof Error ? e.message : typeof e === 'string' ? e : String(e ?? '');
  const short = innermost(text);
  if (short && short.replace(/\.$/, '') !== text.replace(/\s+/g, ' ').trim().replace(/\.$/, '')) keepDetail(code, text);
  return short;
}
