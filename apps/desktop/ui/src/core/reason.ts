/* One short reason from a chained error (owner test 1, 20b: "The message was not sent: The session was not started: Add a folder to
   start: a session works in a project folder." was shown whole). Each layer that caught an error put its own sentence in front with a
   colon, and the last layer often explains itself after one more. A person reads the innermost reason as one sentence; the whole chain
   goes to Diagnostics (host/errors.ts keepDetail) and the log. */
import { keepDetail } from '../host/errors';

/** the innermost reason of a chained message, as one sentence */
export function innermost(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return t;
  /* the layers: a colon followed by a capital letter starts the next one in */
  const layers = t.split(/:\s+(?=[A-Z])/);
  let last = (layers[layers.length - 1] ?? t).trim();
  /* its own explanation after a colon (lower case) is dropped: one sentence */
  const own = last.indexOf(': ');
  if (own > 0) last = last.slice(0, own);
  last = last.replace(/[\s.:;,]+$/, '');
  return last.charAt(0).toUpperCase() + last.slice(1) + '.';
}

/** what went wrong, said in one sentence, the whole chain kept for Diagnostics when it was longer */
export function reasonOf(e: unknown, code = 'hx.ui.failed'): string {
  const text = e instanceof Error ? e.message : typeof e === 'string' ? e : String(e ?? '');
  const short = innermost(text);
  if (short && short.replace(/\.$/, '') !== text.replace(/\s+/g, ' ').trim().replace(/\.$/, '')) keepDetail(code, text);
  return short;
}
