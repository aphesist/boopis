import { kit, modelMark } from '@boopis/ui';
import type { BotLike } from '@boopis/ui';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const named = (m: string): string => modelMark.short(m) || modelMark.called(m) || m;

export interface Escalation { to: string; reason: string; capped?: string | undefined }
export function escalationText(e: Escalation): string {
  return e.capped ? 'Not switched to ' + named(e.to) + ': ' + e.capped : 'Switched to ' + named(e.to) + ' for this step: ' + e.reason;
}
export function escalationLine(e: Escalation): HTMLElement {
  return kit.systemLine({ text: escalationText(e), icon: 'ladder', ...(e.capped ? { word: { text: 'capped', tone: 'owe' } } : {}), attrs: { 'data-escalation': e.capped ? 'capped' : 'escalated' } });
}

export type FailedState = 'failed' | 'retrying' | 'passed';
export interface FailedTurn { gate: string; output?: readonly string[] | undefined; note?: string | undefined; retryWith?: string | undefined; at?: string | undefined }
export function failedTurn(f: FailedTurn, state: FailedState, on: { retry?: () => void; stop?: () => void } = {}): HTMLElement {
  if (state === 'passed') {
    return kit.askCard({ variant: 'form', state: 'answered', ask: f.gate + ' passed when it ran again' + (f.retryWith ? ' on ' + named(f.retryWith) : ''), word: { text: 'passed' + (f.at ? ' ' + f.at : ''), tone: 'ok' }, ...(f.retryWith ? { model: f.retryWith } : { lead: '' }), attrs: { 'data-failed': 'passed' } });
  }
  const retrying = state === 'retrying';
  const action = retrying ? (on.stop ? 'Stop' : '') : on.retry ? (f.retryWith ? 'Retry on ' + named(f.retryWith) : 'Retry') : '';
  const c = kit.filesCard({ files: [], check: { title: f.gate, word: retrying ? 'retrying' : 'failed', tone: retrying ? 'neutral' : 'red', live: retrying, ...(f.output?.length ? { output: f.output.join('\n') } : {}), ...(retrying ? { note: 'Running it again' + (f.retryWith ? ' on ' + named(f.retryWith) : '') + '.' } : f.note ? { note: f.note } : {}) }, ...(action ? { action, actionAttrs: { 'data-action': retrying ? 'stop' : 'retry' } } : {}), attrs: { 'data-failed': state } });
  c.querySelector('[data-files]')?.addEventListener('click', () => { if (retrying) on.stop?.(); else on.retry?.(); });
  return c;
}

export type AskedState = 'needs' | 'yes' | 'no';
interface Answered { onYes?: () => void; onNo?: () => void }
function wireAsked(card: HTMLElement, on: Answered): HTMLElement {
  card.addEventListener('click', (e) => {
    const c = (e.target as Element).closest<HTMLElement>('[data-kit~="Chip"]'); if (!c) return;
    if (c.dataset['value'] === 'yes') on.onYes?.(); else if (c.dataset['value'] === 'no') on.onNo?.();
  });
  card.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); on.onNo?.(); } });
  return card;
}

export interface TeammateAsk { from: BotLike; title: string; quote?: string | undefined; item?: readonly string[] | undefined }
export function teammateAsk(t: TeammateAsk, state: AskedState, on: Answered = {}): HTMLElement {
  const name = t.from.name ?? 'A teammate';
  if (state !== 'needs') return kit.askCard({ variant: 'form', state: 'answered', bot: t.from, ask: state === 'yes' ? 'You accepted: ' + cap(t.title) : 'You denied it', word: { text: state === 'yes' ? 'accepted' : 'denied' }, attrs: { 'data-teammate': state } });
  return wireAsked(kit.askCard({ variant: 'question', state: 'needs', bot: { ...t.from, state: 'needs' }, who: name + ' asks', ask: cap(t.title), ...(t.quote ? { sub: t.quote } : {}), ...(t.item?.length ? { command: t.item.join('\n') } : {}),
    answers: [{ label: 'Accept', value: 'yes', primary: true }, { label: 'Deny', value: 'no', keys: 'esc', outline: true }], something: false, attrs: { 'data-teammate': 'needs' } }), on);
}

export interface RoutineAsk { from: BotLike; name: string; when: string; cost?: string | undefined; quote?: string | undefined; next?: string | undefined }
export function routineAsk(r: RoutineAsk, state: AskedState, on: Answered = {}): HTMLElement {
  const name = r.from.name ?? 'A bot';
  if (state === 'yes') return kit.askCard({ variant: 'form', state: 'answered', bot: r.from, ask: 'You created routine ' + r.name + (r.next ? ', first run ' + r.next : ''), word: { text: 'scheduled' }, attrs: { 'data-routine': 'yes' } });
  if (state === 'no') return kit.askCard({ variant: 'form', state: 'answered', bot: r.from, ask: 'You said not now to ' + r.name, word: { text: 'not now' }, attrs: { 'data-routine': 'no' } });
  return wireAsked(kit.askCard({ variant: 'question', state: 'needs', bot: { ...r.from, state: 'needs' }, who: name + ' asks', ask: 'Create routine ' + r.name + '?', sub: [r.when, r.cost].filter(Boolean).join(' · ') + (r.quote ? ': ' + r.quote : ''),
    answers: [{ label: 'Create routine', value: 'yes', primary: true }, { label: 'Not now', value: 'no', keys: 'esc', outline: true }], something: false, attrs: { 'data-routine': 'needs' } }), on);
}
