// @vitest-environment jsdom
/* A bot's ask for its screen, in its chat (stories v7/bots-computer 1a to 1d). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import type { Bot, ScreenSession, ScreenSource } from '../../data';
import type { AskMessage } from '../../data/ask';
import { createMockProvider } from '../../data/mock-provider';
import { store } from '../../data/store';
import { askAnswers, askRow } from './ask';

const iris = { id: 'iris', name: 'iris', shape: 'orb', color: 'blue' } as unknown as Bot;
const card = (state: AskMessage['state'] = 'needs'): AskMessage => ({ kind: 'ask', id: 'ask-c1', who: 'iris', t: '10:00', ask: 'Sign in to the staging site', state });
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

function mount() {
  const log = { taken: 0, back: 0, released: 0, decided: [] as string[] };
  const control = store(false);
  const session: ScreenSession = { shows: store<'live'>('live'), control, takeOver: () => { log.taken++; control.set(true); return Promise.resolve(); }, handBack: () => { log.back++; control.set(false); return Promise.resolve(); }, snapshot: () => null, mount: () => undefined, unmount: () => undefined, release: () => { log.released++; } };
  const screen: ScreenSource = { open: () => session, start: () => Promise.resolve() };
  const mock = createMockProvider({ simulate: false });
  setProvider({ ...mock, screen, bots: { ...mock.bots, decide: (_b: string, id: string, a: string) => { log.decided.push(id + ':' + a); } } } as never);
  return { log, control };
}
const press = (el: HTMLElement, value: string): void => { el.querySelector<HTMLElement>('[data-kit~="Chip"][data-value="' + value + '"]')?.click(); };
beforeEach(() => { document.body.replaceChildren(); });

describe('the ask card', () => {
  it('offers Take over, I\'m done and Skip; in control it offers Open and I\'m done', () => {
    expect(askAnswers(false, true).map((a) => a.label)).toEqual(['Take over', 'I\'m done', 'Skip']);
    expect(askAnswers(true, true).map((a) => a.label)).toEqual(['Open', 'I\'m done']);
    expect(askAnswers(false, false).map((a) => a.label)).toEqual(['I\'m done', 'Skip']);
  });
  it('Take over takes control and opens the full view, and the card stays while in control', async () => {
    const { log, control } = mount();
    const slot = askRow(iris, card());
    document.body.append(slot);
    press(slot, 'take');
    await tick();
    expect(log.taken).toBe(1);
    expect(document.querySelector('[data-screen-view="iris"]')).not.toBeNull();
    expect(control.get()).toBe(true);
    expect(slot.textContent).toContain('you\'re in control');
    expect(slot.querySelector('[data-value="skip"]')).toBeNull();
  });
  it('I\'m done while in control gives the screen back; before it, it answers the bot', async () => {
    const { log, control } = mount();
    const slot = askRow(iris, card());
    document.body.append(slot);
    press(slot, 'done');
    expect(log.decided).toEqual(['ask-c1:approved']);
    control.set(true);
    press(slot, 'done');
    await tick();
    expect(log.back).toBe(1);
    expect(log.decided).toHaveLength(1);
  });
  it('Skip answers that the bot carries on; Escape does the same', () => {
    const { log } = mount();
    const slot = askRow(iris, card());
    document.body.append(slot);
    press(slot, 'skip');
    slot.firstElementChild?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(log.decided).toEqual(['ask-c1:denied', 'ask-c1:denied']);
  });
  it('folds to one row when it is answered or over, and holds no screen after looking', () => {
    const { log } = mount();
    for (const [state, words] of [['done', 'You handed the computer back'], ['skipped', 'You skipped this step'], ['ended', 'This step is over']] as const) {
      const row = askRow(iris, card(state));
      expect(row.textContent).toContain(words);
      expect(row.querySelector('[data-value]')).toBeNull();
    }
    expect(log.released).toBe(1);   /* the one it looked at to see whether the person has the screen, let go at once */
  });
  it('keeps its in-control card when the question ended meanwhile, and folds when the screen is handed back', async () => {
    const { log, control } = mount();
    control.set(true);
    const slot = askRow(iris, card('ended'));
    document.body.append(slot);
    expect(slot.textContent).toContain('you\'re in control');
    expect(slot.querySelector('[data-value="done"]')).not.toBeNull();
    press(slot, 'done');
    await tick();
    expect(log.back).toBe(1);
    expect(slot.isConnected).toBe(false);
    expect(document.body.textContent).toContain('This step is over');
    const after = askRow(iris, card('ended'));
    expect(after.textContent).toContain('This step is over');
    expect(log.released).toBeGreaterThanOrEqual(1);
  });
  it('lets go of its screen when it leaves the thread', () => {
    vi.useFakeTimers();
    const { log } = mount();
    const slot = askRow(iris, card());
    document.body.append(slot);
    vi.advanceTimersByTime(2100);
    slot.remove();
    vi.advanceTimersByTime(2100);
    expect(log.released).toBe(1);
    vi.useRealTimers();
  });
});
