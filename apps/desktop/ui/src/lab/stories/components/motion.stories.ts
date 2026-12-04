/* The light pass's shared primitives (PLAN §8 P2), each shown working: the layout scheduler's passes, flip. */
import { kit } from '@boopis/ui';
import { read, write } from '../../../core/frame';
import { fill, frames, stage } from '../../story';
import type { Story } from '../../types';

const cmp = (id: string, title: string, covers: string[], states: Story['states']): Story => ({ id: 'components/' + id, title, area: 'components', kind: 'component', covers, states });
const el = (tag: string, cls: string, text = ''): HTMLElement => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };
const bar = (w: number): HTMLElement => { const b = el('div', 'lab-bar'); b.style.cssText = 'height:8px;margin:4px 0;border-radius:4px;background:var(--accent);width:' + String(w) + 'px'; return b; };

/* bars measured in a read pass and grown in the write pass, then measured again after the engine laid them out: the log is the order */
async function passes(root: HTMLElement, n: number): Promise<void> {
  const bars = Array.from({ length: n }, (_, i) => bar(40 + 12 * (i % 9)));
  const log = el('ol', 'lab-log'), rows: string[] = [];
  log.style.cssText = 'margin:8px 0 0;padding-inline-start:20px;font:var(--fs-s)/var(--lh-s) var(--sans);color:var(--text-dim)';
  fill(root, ...bars, log);
  let pass = '', count = 0;
  const say = (p: string): void => { if (p !== pass) { if (pass) rows.push(pass + ' ×' + String(count)); pass = p; count = 0; } count++; };
  await new Promise<void>((done) => {
    for (const [i, b] of bars.entries()) {
      read(() => {
        say('read in the frame'); const w = b.offsetWidth;
        write(() => {
          say('write in the frame'); b.style.width = String(w + 24) + 'px';
          read(() => { say('read after layout'); const w2 = b.offsetWidth; write(() => { say('write after layout'); b.title = String(w2); if (i === n - 1) done(); }); });
        });
      });
    }
  });
  say('');
  for (const r of rows) log.append(el('li', '', r));
  await frames(2);
}

/* rows that trade places: each springs from its old box to its new one; a second change mid-way goes on from where the rows are */
const NAMES = ['atlas', 'iris', 'moss', 'kai', 'nina', 'orla'];
function rows(root: HTMLElement, names: readonly string[], wrap = false): { box: HTMLElement; items: HTMLElement[] } {
  const box = el('div', 'lab-flip');
  box.style.cssText = 'display:flex;gap:var(--sp-2);' + (wrap ? 'flex-wrap:wrap' : 'flex-direction:column');
  const items = names.map((n) => { const r = el('div', 'lab-flip-row', n); r.style.cssText = 'padding:var(--sp-2) var(--sp-3);border-radius:var(--r-card);background:var(--bg-3);color:var(--text)'; return r; });
  box.append(...items);
  const move = kit.button({ label: 'Move the last to the top', variant: 'secondary', attrs: { 'data-lab-move': '' } });
  move.addEventListener('click', () => { void kit.flip(items, () => { box.prepend(box.lastElementChild as Node); }); });
  fill(root, move, box);
  return { box, items };
}
const toTop = (box: HTMLElement) => (): void => { box.prepend(box.lastElementChild as Node); };
const MOVE = [{ name: 'move the last row up', steps: [{ do: 'click', sel: '[data-lab-move]' }], sample: 900 }] as const;

export default [
  cmp('flip', 'Flip', ['primitive:flip'], {
    typical: stage(['typical'], async ({ root }) => { const r = rows(root, NAMES); await kit.flip(r.items, toTop(r.box)); }, { width: 320, interact: MOVE, note: 'the last row moved to the top: every row springs from its old box' }),
    'reversed mid-way': stage(['variant'], async ({ root }) => {
      const r = rows(root, NAMES);
      const there = kit.flip(r.items, toTop(r.box));
      await frames(4);
      await Promise.all([there, kit.flip(r.items, () => { r.box.append(r.box.firstElementChild as Node); })]);
    }, { width: 320, note: 'turned back four frames in: it goes on from where it is, with its velocity (L-motion-4)' }),
    long: stage(['long'], async ({ root }) => {
      const r = rows(root, Array.from({ length: 24 }, (_, i) => (NAMES[i % NAMES.length] ?? '') + ' ' + String(i + 1)), true);
      await kit.flip(r.items, toTop(r.box));
    }, { width: 480 })
  }),
  cmp('layout-scheduler', 'Layout scheduler', ['primitive:frame'], {
    typical: stage(['typical'], async ({ root }) => { await passes(root, 6); }, { width: 360, note: 'reads first, then writes; a read asked for in a write waits for the engine\'s layout, in the same frame' }),
    long: stage(['long'], async ({ root }) => { await passes(root, 40); }, { width: 360 })
  })
];
