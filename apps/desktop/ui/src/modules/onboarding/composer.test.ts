// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { boardFirstRunBots } from '../../lab/board-fixtures';
import '../cards';
import { registered } from '../../core/registry';
import { openBot } from '../bots/room';
import { botsAt } from './bots';
import { meetBoopis, writeLedger } from './ledger';

const tick = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms));
beforeAll(async () => {
  vi.stubGlobal('ResizeObserver', class { observe(): void { } unobserve(): void { } disconnect(): void { } });
  (Element.prototype as unknown as { scrollTo: unknown }).scrollTo ??= function () { };
  await import('../bots/index');
});
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  localStorage.clear(); writeLedger({ sessions: 'done', bots: 'todo' }); meetBoopis();
  setProvider(boardFirstRunBots(false)(createMockProvider({ simulate: false })));
  document.body.replaceChildren();
  const list = document.createElement('div'), view = document.createElement('div'); document.body.append(list, view);
  registered('bots-list')!.mount(list); registered('bots')!.mount(view);
});
const box = (): HTMLElement => document.querySelector<HTMLElement>('.bt-composer .k7-composer__text') as HTMLElement;
const asks = (): string | null => box().getAttribute('data-placeholder');
const send = (t: string): void => { const b = box(); b.textContent = t; b.dispatchEvent(new Event('input', { bubbles: true })); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); };
const said = (): string[] => [...document.querySelectorAll('.bt-log [data-kit~="Bubble"][data-kind="user"]')].map((b) => b.textContent ?? '');

describe('the boopis bot\'s composer in the first run', { timeout: 20000 }, () => {
  it('the name typed there answers the card and leaves it empty; Change it asks through the placeholder; after the build it is the bot\'s again', async () => {
    const sent = vi.spyOn(data().bots, 'send');
    botsAt('name', { you: 'Later', goals: ['Code and reviews'], plan: null }); openBot('boopis'); await tick(120);
    expect(asks()).toBe('Your name, or ask something else');
    send('Sam'); await tick(150);
    expect(sent, 'the name is the card\'s answer, not a message').not.toHaveBeenCalled();
    expect(box().textContent).toBe('');
    expect(said()).toContain('Sam');
    await vi.waitFor(() => { expect(document.querySelector('[data-ob="team"] [data-value="change"]')).toBeTruthy(); });
    document.querySelector<HTMLElement>('[data-ob="team"] [data-value="change"]')?.click(); await tick();
    expect(box().textContent, 'nothing written into it').toBe('');
    expect(asks()).toBe('What should change in the team?');
    send('only two bots'); await tick(200);
    expect(sent).not.toHaveBeenCalled();
    expect(box().textContent).toBe('');
    await vi.waitFor(() => { expect(document.querySelector('[data-ob="team"] [data-value="build"]')).toBeTruthy(); });
    expect(asks()).toBe('Type your answer, or ask something else');
    document.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    await vi.waitFor(() => { expect(document.querySelector('.bt-log')?.textContent).toContain('ready'); });
    expect(box().textContent).toBe('');
    send('hello boopis'); await tick();
    expect(sent, 'the person\'s words, as they typed them').toHaveBeenCalledWith('boopis', 'hello boopis', 'bots');
  });
  it('before the bot is met nothing typed there is sent, and the words stay', async () => {
    localStorage.clear(); writeLedger({ sessions: 'done', bots: 'todo' });
    const sent = vi.spyOn(data().bots, 'send');
    openBot('boopis'); await tick(120);
    expect(document.querySelector('.bt-rows [data-value="boopis"]')?.closest('[hidden]'), 'not in the list before it is met').not.toBeNull();
    const before = said();
    send('hello?'); await tick();
    expect(sent).not.toHaveBeenCalled();
    expect(said()).toEqual(before);
    expect(box().textContent).toBe('hello?');
  });
});
