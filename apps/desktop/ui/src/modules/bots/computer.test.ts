// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { setProvider } from '../../data';
import type { Bot, BotPlace, Place, PlacesSource } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { store } from '../../data/store';
import { computerSection, wordsFor } from './computer';

const P = (o: Partial<Place>): Place => ({ id: 'x', kind: 'server', label: 'x', hint: '', state: 'ok', reason: null, bots: [], ...o });
const BOX = P({ id: 'container', kind: 'container', label: 'This computer', state: 'ready', isDefault: true });
const HERE = P({ id: 'here', kind: 'here', label: 'Directly on this computer', state: 'ready', hidden: true });
const BUILD = P({ id: 'server-build-box', label: 'build-box', hint: 'deploy@build' });
const iris = { id: 'iris', name: 'iris' } as Bot;
const S = (o: Partial<BotPlace> = {}): BotPlace => ({ default: 'container', runtime: 'Docker', place: 'container', usesDefault: true, project: null, ...o });
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

function mount(list: Place[], state: BotPlace, over: Partial<PlacesSource> = {}): { sec: HTMLElement; calls: string[] } {
  const calls: string[] = [];
  const src = { list: store<readonly Place[]>(list), refresh: () => Promise.resolve(), botState: () => Promise.resolve(state),
    useDefault: () => { calls.push('default'); return Promise.resolve(S()); }, setBotPlace: (n: string, p: string) => { calls.push(n + ' ' + p); return Promise.resolve(); }, ...over } as unknown as PlacesSource;
  setProvider({ ...createMockProvider({ simulate: false }), places: src });
  const sec = computerSection(iris) as HTMLElement;
  document.body.replaceChildren(sec);
  return { sec, calls };
}
beforeEach(() => { document.body.replaceChildren(); });

describe('a bot\'s Computer section', () => {
  it('is not drawn where the host has no places', () => {
    setProvider(createMockProvider({ simulate: false }));
    expect(computerSection(iris)).toBeNull();
  });
  it('says "Uses the default" and where that is, or the bot\'s own place and the default', () => {
    expect(wordsFor(iris, S(), [BOX, HERE])).toEqual({ value: 'Uses the default', hint: 'This computer, its own container', meta: 'default' });
    expect(wordsFor(iris, S({ usesDefault: false, place: 'server-build-box' }), [BOX, BUILD])).toEqual({ value: 'build-box', hint: 'Only iris. The default is this computer.', meta: 'build-box' });
  });
  it('reads the bot\'s place and shows it in the field', async () => {
    const { sec } = mount([BOX, HERE, BUILD], S());
    await tick();
    expect(sec.querySelector('.k7-sel__value')?.textContent).toBe('Uses the default');
    expect(sec.querySelector('.k7-shead__value')?.textContent).toBe('default');
  });
  it('says why when the host cannot read it', async () => {
    const { sec } = mount([BOX], S(), { botState: () => Promise.reject(new Error('That bot is not there.')) });
    await tick();
    expect(sec.querySelector('.bt-sheet__error')?.textContent).toBe('That bot is not there.');
  });
  it('shows a bot that lives on a server you rent as its own computer there, always on', () => {
    const engine = P({ id: 'server-build-box', label: 'build-box', engine: true, needs: 'current' });
    const { sec } = mount([BOX, engine], S(), {});
    const there = { id: 'server-build-box/iris', name: 'iris' } as Bot;
    const own = computerSection(there) as HTMLElement;
    expect(own.textContent).toContain('Its own computer · Always on');
    expect(own.textContent).toContain('iris keeps working while this computer is off.');
    expect(own.querySelector('.k7-shead__value')?.textContent).toBe('build-box');
    expect(sec.textContent).not.toContain('Always on');
  });
  it('offers working straight on this computer only where no container program answers', async () => {
    const offered = async (box: Place): Promise<boolean> => {
      const { sec } = mount([box, HERE], S());
      await tick();
      sec.querySelector<HTMLElement>('[data-kit~="SelectorItem"]')?.click();
      const row = document.querySelector('.k7-menu[data-floating] [data-value="here"]') !== null;
      document.querySelector('.k7-menu[data-floating]')?.remove();
      return row;
    };
    expect([await offered(BOX), await offered({ ...BOX, state: 'needs_runtime' })]).toEqual([false, true]);
  });
  it('does not offer a server you rent as a place to send a bot to', async () => {
    const engine = P({ id: 'server-build-box', label: 'build-box', engine: true });
    const { sec } = mount([BOX, engine], S(), {});
    await tick();
    expect(sec.textContent).not.toContain('Always on');
  });
});
