// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setTokenReader } from '@boopis/ui';
import { emit } from '../../core/bus';
import { setProvider } from '../../data';
import type { DataProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { createModsModel } from '../../data/mods-model';
import { themeApi } from '../../styles/theme';
import '../cards';
import type { HxCard } from '../cards';
import { resetMods } from './index';
import { surface } from './surfaces';
import { placeThemeCard, recheck, themeCard } from './theme-card';

let col: HTMLElement;
const wait = (ms = 40): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const no = (): void => undefined;
const model = createModsModel(() => Date.UTC(2026, 10, 19, 12, 0));
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  setTokenReader((t) => ({ '--bg-0': '#0c0b0a', '--bg-1': '#14130f', '--bg-2': '#1c1a17', '--text': '#e9e4da' } as Record<string, string>)[t] ?? null);
  setProvider({ ...createMockProvider({ simulate: false }), mods: { ...model.source, press: no, input: no, select: no, props: no } } as DataProvider);
  document.body.innerHTML = '<div id="col"></div><div id="band" hidden></div>';
  col = document.getElementById('col') as HTMLElement;
  surface.band = document.getElementById('band');
  surface.place = (n) => { col.append(n); };
  resetMods();
  surface.onConversation?.('s1');
});
afterEach(() => { col.replaceChildren(); recheck(); themeApi.use('dark'); setTokenReader(null); vi.restoreAllMocks(); });

it('the same conversation drawn again gives a mod’s band back to the new slot over the composer', () => {
  model.handle('s1', 'mod.render', { component: 'AbovePrompt', plugin: 'm', kind: 'tree', tree: { type: 'Box', props: {}, children: [{ type: 'Text', props: {}, children: ['Running tests'] }] } });
  expect(surface.band?.textContent).toContain('Running tests');
  const fresh = document.createElement('div');
  surface.band?.replaceWith(fresh);
  surface.band = fresh;
  surface.onConversation?.('s1');
  expect(fresh.textContent).toContain('Running tests');
  expect(fresh.hidden).toBe(false);
});

it('moving to another tab looks again at once: a theme card its view set aside holds no preview', async () => {
  const size = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 10, height: 10 } as DOMRect);
  placeThemeCard(themeCard({ plugin: 'dusk', colors: { '--bg-2': '#201e31', '--text': '#e7e4f2', '--brass': '#b8a4f0' }, label: null }) as HxCard);
  await wait();
  expect(themeApi.previewing()).toBe(true);
  size.mockReturnValue({ width: 0, height: 0 } as DOMRect);
  emit('hx:tab', { tab: 'bots' });
  await wait();
  expect(themeApi.previewing()).toBe(false);
});
