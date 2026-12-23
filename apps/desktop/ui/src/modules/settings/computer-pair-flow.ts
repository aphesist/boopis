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
  let end = (): void => undefined, shown = false, at: PairStep | undefined;
  const step = (): PairStep | undefined => at;
  const layer = kit.openOver({ name: 'hx-add-server', leave: () => { if (at) act(at, 'Cancel', document.createElement('button')); } }), host = layer.el;
  const close = (): void => { end(); layer.close(); };
  const draw = (step: PairStep): void => {
    at = step;
    if (step === 'wait' && lazy && !shown) return;
    shown = true;
    const node = kit.wire(Object.assign(document.createElement('div'), { innerHTML: pairDialog(step, vals) }).firstElementChild as HTMLElement);
    node.dataset['step'] = step;
    layer.draw(node);
  };
  host.addEventListener('click', (e) => {
    const t = e.target as Element, step = at;
    if (!step) return;
    if (t.closest('[data-pair-other]')) { act(step, 'On another network?', document.createElement('button')); return; }
    if (t.closest('[data-pair-tailnet]')) { act(step, 'Use it', document.createElement('button')); return; }
    const b = t.closest<HTMLButtonElement>('.k7-dialog__foot .k7-btn');
    if (b && !b.disabled && b.getAttribute('aria-disabled') !== 'true') act(step, b.textContent?.trim() ?? '', b);
  });
  draw(step0);
  return { draw, close, read: (id) => host.querySelector<HTMLInputElement>('[data-pair="' + id + '"]')?.value ?? '', stop: (e) => { end(); end = e; },
    on: (attr) => host.querySelector('[' + attr + ']')?.getAttribute('aria-checked') === 'true', step };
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
  let gone = false, started = false, typed = false;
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
      if (address) { delete vals.error; typed = true; go(address); } else { vals.error = 'Type its address.'; ui.draw('address'); }
    } else if (step === 'code-here' && label === 'They match') {
      kit.setBusy(b, true);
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
    src.pair(address, vals.name ?? null).then(() => { if (!gone) finish(); }, (e: unknown) => {
      if (gone) return;
      if (!typed) { kit.notify(said(e)); finish(); return; }
      started = false; vals.busy = false; vals.error = said(e); ui.stop(() => undefined); ui.draw('address');
    });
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
      kit.setBusy(b, true); asked = true;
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
