/* The two ends of a pairing, as dialogs over the app: this computer waits for a lent one (7a, 7c, 7f) and the lent one says yes and shows
   the code (7b, 7d). Both show the same code; "They match" is each person's answer, and the host does the exchange, the key and the pin. */
import { kit } from '@boopis/ui';
import type { LendState, PairState, PlacesSource } from '../../data/places';
import { pairDialog, spaced, type PairStep, type PairValues } from './computer-pair';
import { said } from './rows';

const LOOK_MS = 1500;
const POLL_MS = 700;

/** a dialog over the app, redrawn per step; `act` hears each press of the foot's buttons with its label */
function over(step0: PairStep, vals: PairValues, act: (step: PairStep, label: string, b: HTMLButtonElement) => void, lazy = false): { draw(step: PairStep): void; close(): void; read(id: string): string; stop(end: () => void): void; on(attr: string): boolean; step(): string | undefined } {
  const host = document.createElement('div');
  host.className = 'hx-add-server';
  let end = (): void => undefined;
  const close = (): void => { end(); host.remove(); document.removeEventListener('keydown', key, true); };
  const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  let shown = false;
  const show = (): void => { if (!shown) { shown = true; (document.getElementById('hx-app') ?? document.body).append(host); } };
  const draw = (step: PairStep): void => {
    if (step !== 'wait' || !lazy) show();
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
    if (t.closest('[data-pair-tailnet]')) { act(step, 'Use it', document.createElement('button')); return; }
    const b = t.closest<HTMLButtonElement>('.k7-dialog__foot .k7-btn');
    if (b && !b.disabled && b.getAttribute('aria-disabled') !== 'true') act(step, b.textContent?.trim() ?? '', b);
  });
  document.addEventListener('keydown', key, true);
  draw(step0);
  return { draw, close, read: (id) => host.querySelector<HTMLInputElement>('[data-pair="' + id + '"]')?.value ?? '', stop: (e) => { end(); end = e; },
    on: (attr) => host.querySelector('[' + attr + ']')?.getAttribute('aria-checked') === 'true', step: () => (host.firstElementChild as HTMLElement | null)?.dataset['step'] };
}

/** the code on the open dialog, in place */
function showCode(code: string | null): void {
  const node = document.querySelector('.hx-add-server [data-step="code-here"] .k7-mono, .hx-add-server [data-step="code-there"] .k7-mono');
  if (node) node.textContent = spaced(code ?? '');
}

/** "Add a computer of yours": wait for a lent computer on the network, or take its address; then the code, to compare with the other's.
    `inline`: the first run's card shows the wait, so the dialog comes only with the code or the address; `other` is its "On another network?" */
export function openPair(src: PlacesSource, inline = false): (() => void) & { other(): void } {
  const vals: PairValues = {};
  let gone = false, started = false;
  const finish = (): void => { gone = true; ui.close(); };
  const ui = over('wait', vals, (step, label, b) => {
    if (label === 'Cancel' || label === 'They don\'t match') {
      if (started) void src.pairing(label === 'Cancel' ? 'cancel' : 'no').catch(() => undefined);
      finish(); return;
    }
    if (label === 'On another network?') { ui.draw('address'); offerTailnet(); return; }
    if (label === 'Use it') { vals.address = tailAddress; const n = ui.read('name'); if (n) vals.name = n; delete vals.tailnet; ui.draw('address'); return; }
    if (label === 'Back') { gone = false; ui.draw('wait'); look(); return; }
    if (step === 'address' && label === 'Connect') {
      const address = ui.read('address').trim();
      vals.address = address; vals.name = ui.read('name').trim() || address;
      if (address) go(address);
    } else if (step === 'code-here' && label === 'They match') {
      b.disabled = true;
      void src.pairing('yes').catch((e: unknown) => { kit.notify(said(e)); });
    }
  }, inline);
  let tailAddress = '';
  /** 7g: where the host sees Tailscale, a computer on it that is on is offered as the address (the one the name says, or the only one) */
  const offerTailnet = (): void => {
    void src.tailnet().then((found) => {
      if (gone || ui.step() !== 'address' || ui.read('address').trim()) return;
      const typed = ui.read('name').trim().toLowerCase().replace(/\s+/g, '-');
      const pick = found.find((f) => f.name === typed) ?? (found.length === 1 ? found[0] : undefined);
      if (!pick) return;
      vals.name = ui.read('name'); vals.address = ''; vals.tailnet = pick.name; tailAddress = pick.address; ui.draw('tailnet');
    }, () => undefined);
  };
  const go = (address: string): void => {
    started = true; vals.code = ''; vals.busy = true; ui.draw('code-here');
    const timer = setInterval(() => {
      void src.pairing('state').then((s: PairState) => {
        if (gone || !s.code) return;
        clearInterval(timer); vals.code = s.code; vals.busy = false; ui.draw('code-here');
      }, () => undefined);
    }, POLL_MS);
    ui.stop(() => { clearInterval(timer); });
    src.pair(address, vals.name ?? null).then(() => { if (!gone) finish(); }, (e: unknown) => { if (!gone) { kit.notify(said(e)); finish(); } });
  };
  const look = (): void => {
    let stopped = false;
    ui.stop(() => { stopped = true; });
    const again = (): void => {
      void src.discover().then((found) => {
        if (stopped || gone) return;
        const first = found[0];
        if (!first) { setTimeout(again, LOOK_MS); return; }
        vals.name = first.name; go(first.address);
      }, () => { if (!stopped && !gone) setTimeout(again, LOOK_MS); });
    };
    again();
  };
  look();
  return Object.assign(() => { ui.close(); }, { other: () => { ui.draw('address'); } });
}

/** "Lend this computer": the person's yes opens the window; the code shows once a computer asks, and "They match" is the answer */
export function openLend(src: PlacesSource, done: () => void): () => void {
  const vals: PairValues = {};
  let asked = false;
  const ui = over('lend', vals, (step, label, b) => {
    if (label === 'Cancel') { void src.lend('close').catch(() => undefined); ui.close(); done(); return; }
    if (step === 'lend') {
      if (label !== 'Yes, lend it') { ui.close(); done(); return; }
      b.disabled = true; asked = true;
      src.lend('open', undefined, ui.on('data-pair-docker')).then((s) => { show(s); ui.draw('code-there'); watch(); }, (e: unknown) => { kit.notify(said(e)); ui.close(); done(); });
    } else if (label === 'They match') {
      void src.lend('yes', vals.code).catch((e: unknown) => { kit.notify(said(e)); });
    } else {
      void src.lend('no', vals.code).then(show).catch(() => undefined);
    }
  });
  /** 7b: the wake row is drawn only when the host can do it; the Docker row stays out until the owner settles Q23 */
  void src.lend('state').then((s) => { if (asked || ui.step() !== 'lend') return; vals.wake = s.offers.wake; ui.draw('lend'); }, () => undefined);
  const show = (s: LendState): void => {
    vals.code = s.code ?? ''; if (s.peer) vals.peer = s.peer;
    showCode(s.code);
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
