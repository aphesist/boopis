/* The light pass's shared primitives (PLAN §8 P2), each shown working: the layout scheduler's passes. */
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

export default [
  cmp('layout-scheduler', 'Layout scheduler', ['primitive:frame'], {
    typical: stage(['typical'], async ({ root }) => { await passes(root, 6); }, { width: 360, note: 'reads first, then writes; a read asked for in a write waits for the engine\'s layout, in the same frame' }),
    long: stage(['long'], async ({ root }) => { await passes(root, 40); }, { width: 360 })
  })
];
