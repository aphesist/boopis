import { el } from '../../core/dom';
import { esc, inlineCodeHTML, kit } from '@boopis/ui';
import type { BlankData } from '../../data';

function countdown(deadline: string, now: number): string {
  const left = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));
  return Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
}

export function blankLine(q: BlankData, answer: string | null, now = Date.now()): string {
  if (q.id) {
    const ans = q.answer ?? null;
    if (ans) return esc(q.question) + ' ' + kit.html.mark({ kind: 'blank', blank: 'filled', text: ans });
    if (q.guess !== undefined) return esc(q.question) + ' ' + kit.html.mark({ kind: 'blank', blank: 'lapsed', text: q.guess });
    if (q.deadline) return esc(q.question) + ' ' + kit.html.mark({ kind: 'blank', blank: 'waiting', text: q.question, countdown: countdown(q.deadline, now), attrs: { 'data-deadline': q.deadline } });
    return esc(q.question);
  }
  const word = answer ?? q.guess ?? null, rw = word ? q.rewrites?.[word] : null;
  if (!word) return esc(q.question);
  const s: readonly [string, string] = rw ? [rw.lead, rw.tail] : (q.free ?? ['Your answer:', '. I will follow it before the PR.']);
  const mark = answer ? kit.html.mark({ kind: 'blank', blank: 'filled', text: answer }) : kit.html.mark({ text: word, state: 'shown', attrs: { 'data-guess': '' } });
  return inlineCodeHTML(s[0]) + ' ' + mark + (/^[.,;]/.test(s[1]) ? '' : ' ') + inlineCodeHTML(s[1]) + (answer ? '' : ' (my guess).');
}
export const blanksIn = (q: BlankData | undefined): readonly BlankData[] => (q ? [...(q.before ?? []), q] : []);
export function splitAt(text: string, q: BlankData | undefined): ReadonlyArray<string | BlankData> | null {
  const inline = blanksIn(q).filter((b) => b.id && b.at !== undefined && b.at <= text.length).sort((x, y) => (x.at ?? 0) - (y.at ?? 0));
  if (!inline.length) return null;
  const out: Array<string | BlankData> = [];
  let from = 0;
  for (const b of inline) { out.push(text.slice(from, b.at).trim(), b); from = b.at ?? from; }
  out.push(text.slice(from).trim());
  return out;
}
export function tickCountdowns(root: Element | null, now = Date.now()): void {
  for (const g of root?.querySelectorAll<HTMLElement>('[data-deadline]') ?? []) {
    const chip = g.querySelector('.k7-count'), d = g.dataset['deadline'];
    if (chip && d) chip.textContent = countdown(d, now);
  }
}
export interface CardHooks { model: string; chosen: string | null; answer(value: string): void; reveal(card: HTMLElement): void }
export function blankCard(q: BlankData, h: CardHooks): HTMLElement {
  const lapsed = q.guess !== undefined && !q.answer && !!q.id, chosen = h.chosen ?? q.guess ?? null;
  const card = kit.askCard({ variant: lapsed ? 'lapsed' : 'question', state: lapsed ? 'lapsed' : chosen ? 'asked' : 'needs', ...(h.model ? { model: h.model } : {}), who: 'asked during the turn', ask: lapsed ? q.question : q.short || q.question, ...(lapsed ? { sub: 'I went on with my guess: ' + (q.guess ?? '') } : {}), answers: q.options.map((o) => ({ label: o, value: o, primary: o === chosen })), attrs: { 'data-blank': '' } });
  card.addEventListener('click', (e) => {
    const c = (e.target as Element).closest<HTMLElement>('[data-kit~="Chip"]'); if (!c) return;
    const v = c.dataset['value'];
    if (v && v !== 'else') { if (v !== h.chosen) h.answer(v); return; }
    const row = card.querySelector<HTMLElement>('.k7-ask__answers'); if (!row) return;
    const field = kit.field({ id: 'ss-blank-own', label: 'Your answer', placeholder: 'Your answer' });
    const input = field.querySelector<HTMLInputElement>('input, textarea');
    row.hidden = true; row.after(field); input?.focus({ preventScroll: true }); h.reveal(card);
    input?.addEventListener('keydown', (k) => {
      if (k.key === 'Enter' && input.value.trim()) { k.preventDefault(); h.answer(input.value.trim()); }
      if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); field.remove(); row.hidden = false; c.focus(); }
    });
  });
  return card;
}
export function blankPara(html: string): HTMLElement { const p = el('p', { class: 'ss-q', 'data-mark-context': '' }); p.innerHTML = html; return p; }
