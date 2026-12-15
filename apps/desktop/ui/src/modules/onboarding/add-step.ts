/* The store row's Add in the first run's chat (the add Settings › Connectors runs, host/connector-add.ts): its cards under the row's exchange,
   never the Settings sheet; which way to run asked as the chat asks (a card whose lines read whole), the row adding only while it runs. */
import { kit } from '@boopis/ui';
import type { AddConnector } from '../../data/places';
import { reveal } from './thread-view';

export type AddEnd = { state: 'idle' | 'added' | 'signin' | 'failed'; why: string };
/** run the add for `id`: `started` once a way is chosen and the add runs (the row says adding), `done` with how it ended */
export function addInChat(add: AddConnector, id: string, name: string, after: HTMLElement, started: () => void, done: (end: AddEnd) => void): void {
  const flow = document.createElement('div'); flow.className = 'hx-ob__flow'; after.after(flow);
  const show = (...kids: Node[]): void => { flow.replaceChildren(...kids); kit.wire(flow); requestAnimationFrame(() => { reveal(flow); }); };
  const choose = (ways: ReadonlyArray<{ label: string; value: string; desc: string }>): Promise<string | null> => new Promise((pick) => {
    /* each way a two-line OptionRow, its meaning never cut (the kit's Menu cuts a description at the row's end) */
    const rows = '<div role="group" aria-label="Ways to run ' + name.replace(/[<>&"]/g, '') + '">' + ways.map((w) => kit.html.optionRow({ label: w.label, meaning: w.desc, value: w.value, attrs: { tabindex: '0' } })).join('') + '</div>';
    const card = kit.askCard({ variant: 'form', state: 'asked', who: 'Add ' + name, ask: 'Which way should ' + name + ' run?', word: { text: '' }, fields: rows, answers: [{ label: 'Not now', value: '' }] });
    card.addEventListener('click', (e) => { const t = e.target as Element, row = t.closest<HTMLElement>('[data-kit~="OptionRow"]'), no = t.closest('.k7-ask__answers [data-value=""]'); if (row) pick(row.dataset['value'] ?? null); else if (no) pick(null); });
    show(card);
  });
  void add(id, { show, choose, start: started }).then((r) => { done({ state: r.state === 'cancelled' ? 'idle' : r.signin ? 'signin' : 'added', why: '' }); },
    (err: unknown) => { done({ state: 'failed', why: 'Could not add it: ' + (err instanceof Error ? err.message : 'that did not work').replace(/[.\s]+$/, '') + '.' }); })
    .finally(() => { flow.remove(); });
}
