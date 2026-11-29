/* One short reason from a chained error (owner test 1, 20b: "The message was not sent: The session was not started: Add a folder to
   start: a session works in a project folder." was shown whole). Each layer that caught an error put its own sentence in front with a
   colon, and the last layer often explains itself after one more. A person reads the innermost reason as one sentence; the whole chain
   goes to Diagnostics (host/errors.ts keepDetail) and the log. */
import { keepDetail } from '../host/errors';

/* a layer that only says the outcome ("The message was not sent", "The session was not started", "It was not made"): the reason is
   what follows it */
const OUTCOME = /^(the |it |this )?[\w.' -]{0,40}\b(was|were) not (sent|started|made|accepted|saved|done)$/i;
/** the reason of a chained message, as one sentence: the outcome layers in front are dropped, then the first reason, without the
    explanation after its colon or a second sentence */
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
  const dot = r.search(/\.\s/);   /* one sentence */
  if (dot > 0) r = r.slice(0, dot);
  r = r.replace(/[\s.:;,]+$/, '');
  /* a sentence starts with a capital, but a file's or the app's name keeps its own case */
  return (/^[a-z][a-z']*(\s|$)/.test(r) && !/^boopis/.test(r) ? r.charAt(0).toUpperCase() + r.slice(1) : r) + '.';
}

/** what went wrong, said in one sentence, the whole chain kept for Diagnostics when it was longer */
export function reasonOf(e: unknown, code = 'hx.ui.failed'): string {
  const text = e instanceof Error ? e.message : typeof e === 'string' ? e : String(e ?? '');
  const short = innermost(text);
  if (short && short.replace(/\.$/, '') !== text.replace(/\s+/g, ' ').trim().replace(/\.$/, '')) keepDetail(code, text);
  return short;
}
