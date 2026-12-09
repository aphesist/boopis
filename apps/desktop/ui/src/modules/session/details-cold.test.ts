// @vitest-environment jsdom
/* The details pane mounts on first need (shell/stages.ts): a request that mounts it opens it at the width and part it asked for, the
   diff (the tools' 520), a mod's pane (the tools), the context row, and `d`'s plain details (the pane's 356). Each case on a fresh module. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('./details');
async function cold(): Promise<{ m: Mod; root: HTMLElement; surface: { openTools?: () => void } }> {
  vi.resetModules();
  const bus = await import('../../core/bus'), st = await import('../../core/state'), dataMod = await import('../../data');
  const { createMockProvider } = await import('../../data/mock-provider');
  dataMod.setProvider(createMockProvider({ simulate: false }));
  document.documentElement.removeAttribute('data-right-tools');
  document.body.innerHTML = '<div id="hx-app" data-right-mode="push"><div id="hx-right"></div></div>';
  const root = document.getElementById('hx-right') as HTMLElement;
  st.setState({ right: 'closed' });
  const m = await import('./details'), conv = await import('./conversation'), mods = await import('../mods/surfaces');
  conv.VIEW.current = createMockProvider({ simulate: false }).sessions.list.get()[0]?.id ?? '';
  /* the shell's part: the pane mounts before the event goes out, and the event opens the panel */
  let mounted = false;
  bus.setBeforeEmit((type) => { if (type === 'hx:open-panel' && !mounted) { mounted = true; m.mountDetails(root); } });
  bus.on('hx:open-panel', () => { st.setState({ right: 'open' }); });
  return { m, root, surface: mods.surface as { openTools?: () => void } };
}
beforeEach(() => { localStorage.clear(); Element.prototype.scrollIntoView = (): void => undefined; });

describe('the details pane opened cold', () => {
  it('a diff opens the tools at their width', async () => {
    const { m } = await cold();
    m.openDiff();
    expect([m.panelKind(), document.documentElement.hasAttribute('data-right-tools')]).toEqual(['diff', true]);
  });
  it('a mod pane opens the tools', async () => {
    const { m, surface } = await cold();
    surface.openTools?.();
    expect([m.panelKind(), document.documentElement.hasAttribute('data-right-tools')]).toEqual(['diff', true]);
  });
  it('the context row keeps its part open', async () => {
    const { m, root } = await cold();
    m.openDetails('context');
    expect([m.panelKind(), document.documentElement.hasAttribute('data-right-tools')]).toEqual(['details', false]);
    expect(root.querySelector('[data-pane-part="context"]')?.getAttribute('aria-expanded')).toBe('true');
  });
  it('`d` (the details as they are) opens at the pane\'s width', async () => {
    const { m, root } = await cold();
    const st = await import('../../core/state');
    st.setState({ right: 'open' });   /* the key opens the panel through the state, the shell mounting the pane first */
    m.mountDetails(root); m.openDetails();
    expect([m.panelKind(), document.documentElement.hasAttribute('data-right-tools')]).toEqual(['details', false]);
  });
});
