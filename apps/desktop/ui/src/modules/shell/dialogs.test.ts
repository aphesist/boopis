/* The store's dialog: the first open draws Browse once (the view it mounts has drawn it; a second draw rebuilt the page during the
   dialog's entrance, j13 G1, L-code-38), a reopen draws it afresh, and a first open on another screen draws that screen. */
import { describe, expect, it, vi } from 'vitest';
import { createMockProvider } from '../../data/mock-provider';
import type { Els } from './ctx';

const tick = (ms = 0): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
/* the view is a lazy chunk: wait until a page is up, then for anything after it */
async function settle(sel: string): Promise<void> { for (let i = 0; i < 100 && !document.querySelector(sel); i++) await tick(20); await tick(60); }

/* a fresh shell module each time, so the store view is mounted by the open under test */
async function fresh(): Promise<{ openStore: typeof import('./dialogs').openStore; draws: () => number }> {
  vi.resetModules();
  const { setProvider: set } = await import('../../data');
  set(createMockProvider({ simulate: false }));
  document.body.innerHTML = '<div id="hx-app"><div id="hx-palette" hidden></div><dialog id="hx-store"></dialog><dialog id="hx-keys-sheet"></dialog></div>';
  const ctx = await import('./ctx');
  ctx.sh.app = document.getElementById('hx-app') as HTMLElement;
  ctx.sh.el = { palette: document.getElementById('hx-palette'), btnSearch: null, settings: { open: false } } as unknown as Els;
  let n = 0;
  /* a draw replaces the whole page under the store's main */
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

  it('a first open on Installed draws Installed', async () => {
    const { openStore } = await fresh();
    openStore('installed'); await settle('#hx-store [data-store-go]');
    expect(document.querySelector('#hx-store [data-store-go="sources"]')).not.toBeNull();
  });
});
