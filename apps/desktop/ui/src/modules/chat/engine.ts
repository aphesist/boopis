import { announce, kit } from '@boopis/ui';
import { data } from '../../data';

export const ENGINE_STOPPED = 'boopis could not reach its engine', ENGINE_START = 'Retry';

export function engineLine(): HTMLElement | null {
  const e = data().engine, s = e?.state.get();
  if (!e || !s?.stopped) return null;
  const line = kit.systemLine({ variant: 'error', icon: 'close', text: ENGINE_STOPPED, ...(e.restart ? { action: ENGINE_START } : {}), attrs: { 'data-engine': '', role: 'status', ...(s.why ? { 'data-tip': s.why } : {}) } });
  const b = line.querySelector<HTMLButtonElement>('[data-line]');
  if (b && s.restarting) b.setAttribute('aria-disabled', 'true');
  b?.addEventListener('click', () => {
    if (b.getAttribute('aria-disabled') === 'true') return;
    announce('Starting boopis\'s engine');
    void e.restart?.().catch((err: unknown) => { kit.notify(err instanceof Error ? err.message : 'boopis\'s engine could not be started.'); });
  });
  return line;
}

export function followEngine(col: () => HTMLElement | null): () => void {
  const e = data().engine;
  if (!e) return () => undefined;
  let watched: HTMLElement | null = null, sig = '';
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(() => { place(); }) : null;
  function place(): void {
    const c = col();
    if (c !== watched) { mo?.disconnect(); watched = c; sig = ''; if (c) mo?.observe(c, { childList: true }); }
    if (!c) return;
    const s = e?.state.get(), now = s?.stopped ? 'stopped' + (s.restarting ? ':restarting' : '') + ':' + (s.why ?? '') : '';
    const old = c.querySelector<HTMLElement>(':scope > [data-engine]');
    if (now === sig && (!old || old === c.lastElementChild) && !!old === !!now) return;
    sig = now;
    const had = old?.contains(document.activeElement) ?? false;
    old?.remove();
    const line = engineLine();
    if (!line) return;
    c.append(line);
    if (had) line.querySelector<HTMLElement>('[data-line]')?.focus({ preventScroll: true });
  }
  const off = e.state.subscribe(() => { place(); });
  place();
  return () => { off(); mo?.disconnect(); };
}
