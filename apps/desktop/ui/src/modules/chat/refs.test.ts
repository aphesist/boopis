// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markdown } from '@boopis/ui';
import { on } from '../../core/bus';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { mentionCtx, resolvePaths, wireRefs } from './refs';

const bots = [{ id: 'nina-2', name: 'nina', handle: 'Nina' }, { id: 'kai', name: 'kai' }];
let log: HTMLElement, root = '', n = 0;
const paths = (resolve: (asked: readonly string[]) => Promise<unknown[]>): void => {
  const p = createMockProvider({ simulate: false });
  setProvider({ ...p, files: { ...p.files, paths: { ...p.files.paths, resolve } as never } });
  root = '/work' + String(++n);
};
const drawn = (): string[] => [...log.querySelectorAll<HTMLElement>('[data-path][data-abs]')].map((b) => b.dataset['path'] ?? '');

beforeEach(() => {
  document.body.innerHTML = '<div class="ui-scroll"></div>';
  log = document.createElement('div');
  document.querySelector('.ui-scroll')?.append(log);
  log.append(markdown('See `src/billing/cents.ts` and `src/gone.ts`.', {}));
});

describe('a name in a message', () => {
  it('is matched by the bot’s handle whatever its case, and by its id only where it has no handle', () => {
    const { mention } = mentionCtx(bots);
    expect(['nina', 'NINA', 'KAI'].map((h) => mention?.(h)?.id)).toEqual(['nina-2', 'nina-2', 'kai']);
    expect(mention?.('nina-2')).toBeNull();
  });
  it('opens that bot’s chat; “@all” names everyone and opens none', () => {
    const opened: string[] = [], off = on('hx:bot-select', (d) => { opened.push(d.id); });
    log.replaceChildren(markdown('@kai and @all', mentionCtx(bots, { everyone: true })));
    wireRefs(log, { bot: () => null } as never);
    const named = [...log.querySelectorAll<HTMLElement>('[data-mention]')];
    expect(named.map((m) => m.dataset['mention'])).toEqual(['kai', '@all']);
    for (const m of named) m.click();
    expect(opened).toEqual(['kai']);
    off();
  });
});

describe('a path in a message', () => {
  const found = { path: 'src/billing/cents.ts', abs: '/work/src/billing/cents.ts', kind: 'file', rel: 'src/billing/cents.ts' };
  it('is a button only where the host found it', async () => {
    paths((asked) => Promise.resolve(asked.map((p) => (p === found.path ? found : null))));
    await resolvePaths(log, [root]);
    expect(drawn()).toEqual(['src/billing/cents.ts']);
  });
  it('stays code while the host cannot say, and is asked again', async () => {
    const ask = vi.fn(() => Promise.reject(new Error('no host')));
    paths(ask);
    await resolvePaths(log, [root]);
    await resolvePaths(log, [root]);
    expect(drawn()).toEqual([]);
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it('turning into a button leaves a conversation that was at its end at its end, and one read further up where it was', async () => {
    paths((asked) => Promise.resolve(asked.map((p) => (p === found.path ? found : null))));
    const sc = document.querySelector('.ui-scroll') as HTMLElement;
    Object.defineProperties(sc, { scrollHeight: { value: 1000 }, clientHeight: { value: 400 } });
    sc.scrollTop = 200;
    await resolvePaths(log, [root]);
    expect(sc.scrollTop).toBe(200);
    log.replaceChildren(markdown('See `src/billing/cents.ts`.', {}));
    sc.scrollTop = 600;
    await resolvePaths(log, [root]);
    expect(sc.scrollTop).toBe(1000);
  });
});
