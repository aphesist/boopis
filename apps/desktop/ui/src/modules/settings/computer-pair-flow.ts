/* The two ends of a pairing, as dialogs over the app: this computer waits for a lent one (7a, 7c, 7f) and the lent one says yes and shows
   the code (7b, 7d). The code is typed on this computer and shown on the other; the host does the proving, the answer, the key and the pin. */
import { kit } from '@boopis/ui';
import type { LendState, PlacesSource } from '../../data/places';
import { pairDialog, type PairStep, type PairValues } from './computer-pair';
import { said } from './rows';

const LOOK_MS = 1500;
const POLL_MS = 1000;

/** a dialog over the app, redrawn per step; `act` hears each press of the foot's buttons with its label */
function over(step0: PairStep, vals: PairValues, act: (step: PairStep, label: string, b: HTMLButtonElement) => void): { draw(step: PairStep): void; close(): void; read(id: string): string; stop(end: () => void): void } {
  const host = document.createElement('div');
  host.className = 'hx-add-server';
  let end = (): void => undefined;
  const close = (): void => { end(); host.remove(); document.removeEventListener('keydown', key, true); };
  const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const draw = (step: PairStep): void => {
    const node = kit.wire(Object.assign(document.createElement('div'), { innerHTML: pairDialog(step, vals) }).firstElementChild as HTMLElement);
    node.dataset['step'] = step;
    host.replaceChildren(node);
    requestAnimationFrame(() => { node.querySelector<HTMLElement>('input:not([disabled])')?.focus(); });
  };
  host.addEventListener('click', (e) => {
    const t = e.target as Element, step = (host.firstElementChild as HTMLElement | null)?.dataset['step'] as PairStep | undefined;
    if (!step) return;
    if (t.closest('[data-dialog-close]')) { act(step, 'Cancel', document.createElement('button')); return; }
    if (t.closest('[data-pair-other]')) { act(step, 'On another network?', document.createElement('button')); return; }
    const b = t.closest<HTMLButtonElement>('.k7-dialog__foot .k7-btn');
    if (b && !b.disabled && b.getAttribute('aria-disabled') !== 'true') act(step, b.textContent?.trim() ?? '', b);
  });
  document.addEventListener('keydown', key, true);
  draw(step0);
  (document.getElementById('hx-app') ?? document.body).append(host);
  return { draw, close, read: (id) => host.querySelector<HTMLInputElement>('[data-pair="' + id + '"]')?.value ?? '', stop: (e) => { end(); end = e; } };
}

/** "Add a computer of yours": wait for a lent computer on the network, or take its address; then the code, typed here */
export function openPair(src: PlacesSource): () => void {
  const vals: PairValues = {};
  let address: string | null = null, gone = false;
  const ui = over('wait', vals, (step, label, b) => {
    if (label === 'Cancel' || label === 'They don\'t match') { gone = true; ui.close(); return; }
    if (label === 'On another network?') { ui.draw('address'); return; }
    if (label === 'Back') { gone = false; ui.draw('wait'); look(); return; }
    if (step === 'address' && label === 'Connect') {
      address = ui.read('address').trim(); vals.address = address; vals.name = ui.read('name').trim() || address;
      if (address) { vals.code = ''; vals.typing = true; ui.draw('code-here'); }
    } else if (step === 'code-here' && label === 'They match') {
      vals.code = ui.read('code'); b.disabled = true;
      src.pair(address, vals.code, vals.name ?? null).then(() => { gone = true; ui.close(); }, (e: unknown) => { kit.notify(said(e)); b.disabled = false; });
    }
  });
  const look = (): void => {
    let stopped = false;
    ui.stop(() => { stopped = true; });
    const again = (): void => {
      void src.discover().then((found) => {
        if (stopped || gone) return;
        const first = found[0];
        if (!first) { setTimeout(again, LOOK_MS); return; }
        address = first.address; vals.name = first.name; vals.code = ''; vals.typing = true;
        ui.draw('code-here');
      }, () => { if (!stopped && !gone) setTimeout(again, LOOK_MS); });
    };
    again();
  };
  look();
  return ui.close;
}

/** "Lend this computer": the person's yes opens the window and shows the code; the codes matching is the person's answer */
export function openLend(src: PlacesSource, done: () => void): () => void {
  const vals: PairValues = {};
  const ui = over('lend', vals, (step, label, b) => {
    if (label === 'Cancel') { void src.lend('close').catch(() => undefined); ui.close(); done(); return; }
    if (step === 'lend') {
      if (label !== 'Yes, lend it') { ui.close(); done(); return; }
      b.disabled = true;
      src.lend('open').then((s) => { show(s); ui.draw('code-there'); watch(); }, (e: unknown) => { kit.notify(said(e)); ui.close(); done(); });
    } else if (label === 'They match') {
      void src.lend('yes').catch((e: unknown) => { kit.notify(said(e)); });
    } else {
      void src.lend('no').then(show).catch(() => undefined);
    }
  });
  const show = (s: LendState): void => {
    vals.code = s.code ?? ''; if (s.peer) vals.peer = s.peer;
    const node = document.querySelector('.hx-add-server [data-step="code-there"] .k7-mono');
    if (node) node.textContent = vals.code.length === 6 ? vals.code.slice(0, 3) + ' ' + vals.code.slice(3) : vals.code;
  };
  const watch = (): void => {
    const timer = setInterval(() => {
      void src.lend('state').then((s) => {
        if (s.paired) { clearInterval(timer); ui.close(); done(); return; }
        if (!s.open) { clearInterval(timer); void src.lend('close').catch(() => undefined); ui.close(); done(); return; }
        if (s.peer && s.peer !== vals.peer) { vals.peer = s.peer; show(s); ui.draw('code-there'); }
        show(s);
      }, () => undefined);
    }, POLL_MS);
    ui.stop(() => { clearInterval(timer); });
  };
  return ui.close;
}
