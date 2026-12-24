// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registered } from '../../core/registry';
import { setState } from '../../core/state';
import { setProvider } from '../../data';
import type { BotsAdmin, DataProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { withLiveSheet } from '../../lab/settings-fixtures';
import '../cards';
import { S } from './model';
import { freshOf, interviewing, openNew } from './new-bot';
import { openBot } from './room';
import './index';
import { openSettings } from './settings';

let admin: BotsAdmin, p: DataProvider, removed: string[];
const q = <T extends HTMLElement = HTMLElement>(s: string): T => { const n = document.querySelector<T>(s); if (!n) throw new Error('missing ' + s); return n; };
const flush = async (ms = 40): Promise<void> => { await vi.advanceTimersByTimeAsync(ms); };
beforeEach(() => {
  localStorage.clear(); vi.useFakeTimers(); removed = [];
  vi.stubGlobal('ResizeObserver', class { observe = (): void => undefined; unobserve = (): void => undefined; disconnect = (): void => undefined; });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Object.assign(Element.prototype, { animate: () => undefined, scrollIntoView: () => undefined });
  p = withLiveSheet(createMockProvider({ simulate: false }), 'atlas');
  admin = p.bots.admin as BotsAdmin;
  admin.create = (draft) => Promise.resolve(p.bots.create(draft));
  admin.remove = (id) => { removed.push(id); return Promise.resolve(); };
  setProvider({ ...p, bots: { ...p.bots, discard: undefined } } as never);
  Object.assign(S, { bots: [], view: 'bot', sel: null, sheetOpen: false, sheetFor: null });
  document.body.innerHTML = '<div></div><div></div>';
  registered('bots-list')?.mount(document.body.children[0] as HTMLElement); registered('bots')?.mount(document.body.children[1] as HTMLElement);
  setState({ tab: 'bots' });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('a new bot', () => {
  const make = async (): Promise<string> => { openNew(); q('#hx-new-bot [data-go]').click(); await flush(400); return S.sel ?? ''; };
  it('while it is made the Button keeps the focus; one made that never arrives in the roster is taken away again', async () => {
    admin.create = () => Promise.resolve({ id: 'lost' } as never);
    openNew();
    const go = q('#hx-new-bot [data-go]');
    go.click();
    expect(document.activeElement).toBe(go);
    await flush(60_000);
    expect(q('#hx-new-bot .bt-nb__fail').textContent).not.toBe('');
    expect(removed).toEqual(['lost']);
  });
  it('its interview ends when another tab is chosen', async () => {
    const id = await make();
    expect(interviewing(id)).toBe(true);
    setState({ tab: 'session' }); await flush();
    expect(interviewing(id)).toBe(false);
  });
  it('an answer that comes after the interview was left draws nothing', async () => {
    let late: (v: unknown) => void = () => undefined;
    admin.interview = () => new Promise((r) => { late = r as never; });
    const id = await make(), flow = freshOf(id);
    q('.bt-iv [data-iv="0"] .k7-ask__choice[data-value]').click(); await flush(100);
    openBot('atlas'); await flush();
    late({ ok: true, ack: 'Great.', ask: 'What kind?', choices: ['Blog posts', 'Emails', 'Docs'] }); await flush();
    expect(flow?.cards).toHaveLength(1);
  });
});

describe('what the engine could not say of a live bot', () => {
  const without = (info: object): void => {
    const base = p.bots.snapshot;
    setProvider({ ...p, bots: { ...p.bots, snapshot: () => { const s = base(); return { ...s, bots: s.bots.map((b) => (b.info ? { ...b, info: { ...b.info, ...info } } : b)) }; } } } as never);
    S.bots = [];
  };
  it('of its routines and its tools is said in the sheet, with why, and is never none', async () => {
    const sheet = async (info: object): Promise<string> => {
      without(info);
      registered('bots')?.mount(document.body.children[1] as HTMLElement);
      openBot('atlas'); openSettings('atlas'); await flush();
      return q('.bt-sheet').textContent ?? '';
    };
    const none = await sheet({ jobs: [], toolsets: [] }), routines = q('.bt-sheet .bt-routines').textContent;
    const said = await sheet({ jobs: null, toolsets: null, notes: { jobs: 'The schedule did not answer.', detail: 'Its settings did not answer.' } });
    expect(none).not.toContain('did not answer');
    expect(said).toContain('The schedule did not answer.');
    expect(q('.bt-sheet .bt-routines').textContent).not.toContain(routines);
    expect(said).toContain('Its settings did not answer.');
    expect(document.querySelector('.bt-sheet [data-switch^="ts-"]')).toBeNull();
  });
  it('skills the engine could not list are unknown, never none', async () => {
    without({ skills: null });
    const shell = document.createElement('aside');
    shell.id = 'hx-right-shell';
    document.body.append(shell);
    registered('bots')?.mount(document.body.children[1] as HTMLElement);
    setState({ tab: 'bots', right: 'open' });
    openBot('atlas'); await flush();
    q('#hx-right-shell [data-kit~="Segmented"] [data-value="library"]').click(); await flush();
    const said = [...document.querySelectorAll('#hx-right-shell .k7-row[data-settings="role"]')].map((r) => r.textContent).join();
    expect(said).toContain('unknown');
    setState({ right: 'closed' });
  });
});

describe('a live bot’s sheet', () => {
  beforeEach(async () => { openSettings('atlas'); await flush(); });
  it('a refused delete is said, and the buttons can be pressed again', async () => {
    admin.remove = () => Promise.reject(new Error('its folder is in use'));
    q('.bt-sheet [data-act="delete"]').click(); await flush();
    const sure = q('[data-delete-act="sure"]');
    sure.click(); sure.click(); await flush();
    expect(q('[data-delete-error]').textContent).toContain('its folder is in use');
    expect(['cancel', 'sure', 'archive'].map((a) => q<HTMLButtonElement>('[data-delete-act="' + a + '"]').disabled)).toEqual([false, false, false]);
  });
  it('a cap is saved only as a number, or as none', async () => {
    const saved: unknown[] = [];
    admin.saveOwn = (_id, patch) => { saved.push(patch); return Promise.resolve(); };
    const cap = q<HTMLInputElement>('.bt-sheet input[inputmode="decimal"]');
    const write = async (words: string): Promise<void> => { cap.value = words; cap.dispatchEvent(new Event('input', { bubbles: true })); await flush(10_000); };
    for (const words of ['five', '5 dollars', '-5', '1.2.3']) await write(words);
    expect(saved).toEqual([]);
    await write('2.50'); await write('');
    expect(saved).toEqual([{ cfg: { cap: '2.50' } }, { cfg: { cap: '' } }]);
  });
  it.each([['a routine', 'job-', 'setRoutinePaused'], ['a tool', 'ts-', 'setToolsets']] as const)('a change of %s the host refuses puts its switch back, with the reason', async (_what, kind, call) => {
    const asked = vi.fn(() => Promise.reject(new Error('the engine is busy')));
    admin[call] = asked as never;
    const sw = q('.bt-sheet [data-switch^="' + kind + '"]'), was = sw.getAttribute('aria-checked');
    sw.click();
    expect(sw.getAttribute('aria-checked')).not.toBe(was);
    await flush();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(sw.getAttribute('aria-checked')).toBe(was);
    expect(q('.bt-sheet').textContent).toContain('the engine is busy');
  });
  it('a governance the host refuses goes back to what is saved, with the reason', async () => {
    admin.saveOwn = () => Promise.reject(new Error('Governed mode needs a frontier model.'));
    const radios = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.bt-sheet [role="radio"]')].filter((x) => /^(Ung|G)overned$/.test(x.textContent ?? ''));
    const on = (): string | null | undefined => radios().find((x) => x.getAttribute('aria-checked') === 'true')?.textContent, was = on();
    expect(was).toBeTruthy();
    radios().find((x) => x.textContent !== was)?.click(); await flush();
    expect(on()).toBe(was);
    expect(q('.bt-sheet').textContent).toContain('Governed mode needs a frontier model.');
  });
});
