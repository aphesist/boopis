// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formsHost } from '../modules/cards/forms-host';
import { setProvider } from '../data';
import { createMockProvider } from '../data/mock-provider';
import { entries } from '../data/providers';
import type { Way } from '../data/providers';
import { baseline, state } from './provider-states.fixture';
import type { ProviderState, ProvidersBridge } from './providers-bridge';
import { actionsFor, mountProviders, statusWord } from './providers-view';
import type { ProvidersView } from './providers-view';
import { brandOf } from './signin-brands';

const LEAVE = 'leave this form';
const ways = (): Way[] => entries().flatMap((e) => e.ways);
const wayOf = (id: string): Way => { const w = ways().find((x) => x.id === id); if (!w) throw new Error('no way ' + id); return w; };
const KEY_WAY = ways().find((w) => w.kind === 'key')?.id ?? '';
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('what a row says and offers', () => {
  it('a way not read has a word of its own, none of a state it could be in', () => {
    const states = (['connected', 'signed_out', 'needs_key', 'not_found', 'error'] as const).map((s) => statusWord(state('x.key', s)));
    expect(statusWord(null)).toBeTruthy();
    expect(states).not.toContain(statusWord(null));
  });
  it('nothing is guessed about a way the host has not told of, and nothing offered', () => {
    for (const w of ways().filter((x) => x.kind !== 'custom')) { expect(actionsFor(w, null, true), w.id).toEqual([]); }
  });
  it('a subscription this engine cannot run offers nothing to press', () => {
    const w = wayOf('anthropic.signin');
    expect(actionsFor(w, state(w.id, 'error', { code: 'hx.setup.subscription_unavailable' }), true)).toEqual([]);
    expect(actionsFor(w, state(w.id, 'signed_out'), true).length).toBeGreaterThan(0);
  });
  it('a lab\'s sign-in button stands only on that lab\'s own sign-in, never on a key or on a program the person runs', () => {
    const branded = ways().filter((w) => brandOf(w.id));
    expect(branded.length).toBeGreaterThan(0);
    for (const w of branded) { expect(w.kind, w.id).toBe('signin'); expect(w.signin?.flow, w.id).not.toBe('cli_drive'); }
  });
});

describe('a form that is open over the list', () => {
  let page: HTMLElement, view: ProvidersView, reads: number, keys: unknown[];
  setProvider(createMockProvider({ simulate: false }));
  const before = formsHost();
  beforeEach(async () => {
    page = document.createElement('div'); document.body.append(page); reads = 0; keys = [];
    const bridge = { list: () => { reads++; return Promise.resolve(baseline() as ProviderState[]); }, probe: () => Promise.resolve([]), testEndpoint: () => Promise.resolve({ outcome: 'listed', models: ['m'] }), addEndpoint: (r: { key: unknown }) => { keys.push(r.key); return Promise.resolve(state('custom.x', 'connected')); } } as unknown as ProvidersBridge;
    view = mountProviders(page, { bridge, notify: () => undefined, settle: 0, layout: { title: 'x', back: LEAVE, planHtml: () => `<button data-do="key" data-way="${KEY_WAY}"></button><button data-do="endpoint"></button>` } } as never);
    await view.ready;
  });
  afterEach(() => { view.destroy(); page.remove(); });
  const flow = (): HTMLElement => page.querySelector('[data-prov-flow]') as HTMLElement;
  it('is not taken away by a refresh, with what was typed in it', async () => {
    page.querySelector<HTMLElement>('[data-do="key"]')?.click();
    const input = flow().querySelector<HTMLInputElement>('input[data-secret="key"]') as HTMLInputElement;
    input.value = 'typed';
    const was = reads;
    await view.refresh({ probe: true });
    expect(reads).toBe(was);
    expect(flow().querySelector('input[data-secret="key"]')).toBe(input);
  });
  it('gives the app its own forms back when it closes', async () => {
    page.querySelector<HTMLElement>('[data-do="key"]')?.click();
    expect(formsHost()).not.toBe(before);
    [...flow().querySelectorAll('button')].find((b) => b.textContent?.includes(LEAVE))?.click();
    await tick();
    expect(formsHost()).toBe(before);
    expect(flow().hidden).toBe(true);
  });
  it('drops a typed endpoint key when it is left', async () => {
    const values = { name: 'x', base_url: 'http://localhost:1/v1' };
    const toSave = async (): Promise<ReturnType<typeof formsHost>> => {
      page.querySelector<HTMLElement>('[data-do="endpoint"]')?.click();
      await formsHost().submit('t', { values, secrets: { key: 'typed' } } as never);
      await tick();
      return formsHost();
    };
    await (await toSave()).submit('s', { values, secrets: {} } as never);
    expect(keys).toEqual(['typed']);
    await tick();
    const left = await toSave();
    [...flow().querySelectorAll('button')].find((b) => b.textContent?.includes(LEAVE))?.click();
    await left.submit('s', { values, secrets: {} } as never);
    expect(keys).toEqual(['typed', null]);
  });
});
