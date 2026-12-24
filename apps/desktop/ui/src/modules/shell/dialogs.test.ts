import { describe, expect, it, vi } from 'vitest';
import { createMockProvider } from '../../data/mock-provider';
import type { Els } from './ctx';

const tick = (ms = 0): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
async function settle(sel: string): Promise<void> { for (let i = 0; i < 100 && !document.querySelector(sel); i++) await tick(20); await tick(60); }

async function fresh(): Promise<{ openStore: typeof import('./dialogs').openStore; draws: () => number }> {
  vi.resetModules();
  const { setProvider: set } = await import('../../data');
  set(createMockProvider({ simulate: false }));
  document.body.innerHTML = '<div id="hx-app"><div id="hx-palette" hidden></div><dialog id="hx-store"></dialog><dialog id="hx-keys-sheet"></dialog></div>';
  const ctx = await import('./ctx');
  ctx.sh.app = document.getElementById('hx-app') as HTMLElement;
  ctx.sh.el = { palette: document.getElementById('hx-palette'), btnSearch: null, settings: { open: false } } as unknown as Els;
  let n = 0;
  new MutationObserver((ms) => { for (const m of ms) if ((m.target as Element).id === 'hx-store-main' && m.addedNodes.length) n++; })
    .observe(document.getElementById('hx-store') as HTMLElement, { childList: true, subtree: true });
  const { openStore } = await import('./dialogs');
  return { openStore, draws: () => n };
}

describe('opening the store', () => {
  it('draws Browse once on the first open, and again on a reopen', async () => {
    const { openStore, draws } = await fresh();
    openStore(); await settle('#hx-store .hx-store__list');
    expect(document.querySelector('#hx-store .hx-store__list')).not.toBeNull();
    expect(draws()).toBe(1);
    (document.getElementById('hx-store') as HTMLDialogElement).removeAttribute('open');
    openStore(); await tick(60);
    expect(draws()).toBe(2);
  });

  it('reads the sources that are due at every open, and a view that did not mount is tried again at the next', async () => {
    let made = 0, reads = 0;
    vi.doMock('../store/view', () => ({ mountStore: () => { if (++made === 1) throw new Error('broken'); return { show: () => undefined, readDue: async () => { reads++; } }; } }));
    try {
      const { openStore } = await fresh(), shut = (): void => { (document.getElementById('hx-store') as HTMLDialogElement).removeAttribute('open'); };
      openStore(); await tick(60);
      expect([made, reads]).toEqual([1, 0]);
      shut(); openStore(); await tick(60);
      expect([made, reads]).toEqual([2, 1]);
      shut(); openStore(); await tick(60);
      expect([made, reads]).toEqual([2, 2]);
    } finally { vi.doUnmock('../store/view'); }
  });

  it('a first open on Installed draws Installed', async () => {
    const { openStore } = await fresh();
    openStore('installed'); await settle('#hx-store [data-store-go]');
    expect(document.querySelector('#hx-store [data-store-go="sources"]')).not.toBeNull();
  });
});
