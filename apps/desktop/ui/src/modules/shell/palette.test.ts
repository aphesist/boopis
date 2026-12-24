import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '@boopis/ui';
import { data, setProvider } from '../../data';
import type { ArchivedBot, DataProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { themeApi } from '../../styles/theme';
import { store } from '../../data/store';
import { sh } from './ctx';
import type { Els } from './ctx';
import { closePalette, openPalette, renderPalette, runPal, score } from './palette';

describe('palette scoring', () => {
  const item = { label: 'Hide sidebar', meta: 'layout', keys: 'sidebar left' };
  it('an empty query matches everything', () => { expect(score(item, '')).toBe(1); });
  it('every word must match somewhere, or the item is out', () => {
    expect(score(item, 'hide sidebar')).toBeGreaterThan(0);
    expect(score(item, 'hide zebra')).toBe(0);
  });
  it('a match at the start of the label beats one in the middle, and the label beats the keywords', () => {
    expect(score(item, 'hide')).toBeGreaterThan(score(item, 'sidebar'));
    expect(score(item, 'sidebar')).toBeGreaterThan(score(item, 'left'));
  });
  it('is case-insensitive through the caller (queries are lower-cased before scoring)', () => {
    expect(score({ label: 'Settings' }, 'set')).toBeGreaterThan(0);
  });
});

describe('the palette\'s commands and lists', () => {
  const input = (): HTMLInputElement => document.getElementById('hx-palette-input') as HTMLInputElement;
  const list = (): HTMLElement => document.getElementById('hx-palette-list') as HTMLElement;
  const rows = (): string[] => [...list().querySelectorAll('[data-kit-part="CommandPaletteRow"]')].map((r) => r.querySelector('.k7-cpal__label')?.textContent ?? '');
  const heads = (): string[] => [...list().querySelectorAll('.k7-cpal__head')].map((r) => r.textContent ?? '');
  const shown = (): string => document.querySelector('.k7-notify .k7-notice__text')?.textContent ?? '';
  const flush = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(20); for (let i = 0; i < 8; i++) await Promise.resolve(); };
  const type = (text: string): void => { input().value = text; renderPalette(); };
  const run = (label: string): void => { runPal([...list().querySelectorAll('[data-kit-part="CommandPaletteRow"]')].findIndex((r) => r.querySelector('.k7-cpal__label')?.textContent === label)); };
  function mount(provider: DataProvider): void {
    setProvider(provider);
    document.body.innerHTML = '<div id="hx-palette" hidden><input id="hx-palette-input"><div id="hx-palette-list"></div></div><button id="hx-btn-search"></button>';
    sh.el = { palette: document.getElementById('hx-palette'), palInput: input(), palList: list(), btnSearch: document.getElementById('hx-btn-search'), settings: { open: false } } as unknown as Els;
  }
  beforeEach(() => {
    kit.notifyReset();
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 0));
    Element.prototype.scrollIntoView = (): void => undefined;
  });
  afterEach(() => { closePalette(true); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('offers nothing that does nothing: no dock to open with nothing waiting, no minimised dock, one theme command', () => {
    mount(createMockProvider({ simulate: false }));
    openPalette({}); type('> dock');
    expect(rows()).not.toContain('Minimise the dock');
    expect(rows()).not.toContain('Expand or collapse the dock');
    type('theme');
    expect(rows().filter((r) => r !== 'Appearance and theme')).toEqual(['Use the light theme']);
  });
  it('offers the other theme by its name, and no third one', () => {
    mount(createMockProvider({ simulate: false }));
    openPalette({}); type('use theme');
    expect(rows()).toEqual(['Use the light theme']);
    run('Use the light theme');
    expect(themeApi.get().theme).toBe('light');
    openPalette({}); type('use theme');
    expect(rows()).toEqual(['Use the dark theme']);
    themeApi.use('dark');
  });
  it('a row that stays in the results keeps its element while you type, and the results stay in groups, best hit first', () => {
    mount(createMockProvider({ simulate: false }));
    openPalette({}); type('s');
    const shown = (): Element[] => [...list().querySelectorAll('[data-kit-part="CommandPaletteRow"]')], name = (r: Element): string => r.querySelector('.k7-cpal__label')?.textContent ?? '', was = shown();
    expect(new Set(heads()).size).toBe(heads().length);
    type('se');
    const stay = shown().filter((r) => was.some((w) => name(w) === name(r)));
    expect(stay.length).toBeGreaterThan(0);
    expect(stay.every((r) => was.includes(r))).toBe(true);
    expect(new Set(heads()).size).toBe(heads().length);
  });
  it('“>” finds commands alone, “@” bots alone', () => {
    const p = createMockProvider({ simulate: false });
    mount(p);
    const found = (words: string): string[] => { type(words); return [...list().querySelectorAll('[data-kit-part="CommandPaletteRow"] .k7-cpal__label')].map((r) => r.textContent ?? ''); };
    openPalette({});
    const names = p.bots.snapshot().bots.map((b) => b.name), bots = found('@'), commands = found('>');
    expect(bots.length).toBeGreaterThan(0);
    expect(bots.every((x) => names.includes(x))).toBe(true);
    expect(commands.length).toBeGreaterThan(0);
    expect(commands.some((x) => names.includes(x) || p.sessions.list.get().some((s) => s.title === x))).toBe(false);
  });
  it('with nothing found the list is no listbox and the field points at no row', () => {
    mount(createMockProvider({ simulate: false }));
    openPalette({}); type('theme');
    expect([list().getAttribute('role'), input().hasAttribute('aria-activedescendant')]).toEqual(['listbox', true]);
    type('zzzz');
    expect([list().getAttribute('role'), list().getAttribute('aria-label'), input().hasAttribute('aria-activedescendant')]).toEqual([null, null, false]);
  });
  it('Restore bot is a command while there are archived bots, and is not offered when there are none', () => {
    mount(createMockProvider({ simulate: false }));
    openPalette({}); type('restore');
    expect(rows()).toEqual(['Restore bot…']);
    const arch = store<readonly ArchivedBot[]>([]);
    const p = createMockProvider({ simulate: false });
    mount({ ...p, bots: { ...p.bots, archived: arch } });
    openPalette({}); type('restore');
    expect(rows()).toEqual([]);
  });
  it('its archived bots are not in the palette until it is asked', () => {
    mount(createMockProvider({ simulate: false }));
    openPalette({}); type('ledger');
    expect(rows()).toEqual([]);
  });
  it('running it lists the archived bots alone, by the name they return to, with when they were archived', () => {
    mount(createMockProvider({ simulate: false }));
    openPalette({}); type('restore'); run('Restore bot…');
    expect(document.getElementById('hx-palette')?.hidden).toBe(false);
    expect(input().placeholder).toBe('Restore which bot');
    expect(heads()).toEqual(['Archived bots']);
    expect(rows()).toEqual(['ledger', 'nina']);
    expect([...list().querySelectorAll('.k7-cpal__meta')].map((n) => n.textContent)).toEqual(['Archived yesterday', 'Archived mon']);
    type('led');
    expect(rows()).toEqual(['ledger']);
  });
  it('choosing one restores it and says so', async () => {
    mount(createMockProvider({ simulate: false }));
    openPalette({}); type('restore'); run('Restore bot…');
    run('ledger');
    await flush();
    expect(shown()).toBe('Restored ledger');
    expect(data().bots.snapshot().bots.some((b) => b.id === 'ledger')).toBe(true);
    expect(data().bots.archived.get().map((a) => a.was)).toEqual(['nina']);
    expect(document.getElementById('hx-palette')?.hidden).toBe(true);
  });
  it('a name that is in use is refused with the same words, and the bot stays archived', async () => {
    mount(createMockProvider({ simulate: false }));
    openPalette({}); type('restore'); run('Restore bot…');
    run('nina');
    await flush();
    expect(shown()).toBe('Could not restore nina: there is a teammate called nina already; archive or delete it, then restore');
    expect(data().bots.archived.get().map((a) => a.was)).toEqual(['ledger', 'nina']);
  });
  it('stays while one is still archived after another is restored', async () => {
    mount(createMockProvider({ simulate: false }));
    openPalette({}); type('restore'); run('Restore bot…'); run('ledger');
    await flush();
    openPalette({}); type('restore');
    expect(rows()).toEqual(['Restore bot…']);
  });
});

describe('a new session with nothing in it is no palette row (QA A13)', () => {
  const list = (): HTMLElement => document.getElementById('hx-palette-list') as HTMLElement;
  const labels = (): string[] => [...list().querySelectorAll('.k7-cpal__label')].map((r) => r.textContent ?? '');
  it('is left out until it has a turn', () => {
    const p = createMockProvider({ simulate: false });
    setProvider(p);
    document.body.innerHTML = '<div id="hx-palette" hidden><input id="hx-palette-input"><div id="hx-palette-list"></div></div><button id="hx-btn-search"></button>';
    sh.el = { palette: document.getElementById('hx-palette'), palInput: document.getElementById('hx-palette-input'), palList: list(), btnSearch: document.getElementById('hx-btn-search'), settings: { open: false } } as unknown as Els;
    Element.prototype.scrollIntoView = (): void => undefined;
    data().sessions.create(null);
    openPalette({ scope: 'items' });
    expect(labels()).not.toContain('New session');
    expect(labels()).toContain('proration drift in src/billing');
    closePalette(true);
  });
});

describe('the palette scrim', () => {
  it('is its own layer after the palette, shown with it, and the palette has no background', () => {
    const css = readFileSync(join(__dirname, 'shell.css'), 'utf8'), page = readFileSync(join(__dirname, '..', '..', '..', 'index.html'), 'utf8');
    expect(css.match(/^\.hx-palette \{[^}]*\}/m)?.[0]).not.toMatch(/background/);
    expect(css).toMatch(/\.hx-palette \+ \.hx-palette-scrim \{[^}]*background: var\(--scrim\)/);
    expect(css).toMatch(/\.hx-palette, \.hx-palette \+ \.hx-palette-scrim \{ animation: hx-fade/);
    expect(css).toMatch(/\.hx-palette\[hidden\] \+ \.hx-palette-scrim \{ display: none; \}/);
    expect(page).toMatch(/<div class="hx-palette" id="hx-palette" hidden><\/div>\s*<div class="hx-palette-scrim" aria-hidden="true"><\/div>/);
  });
});
