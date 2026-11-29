// @vitest-environment jsdom
/* A bot's composer (QA on 0.1.10): D1, it was not cleared after Send (a turn starting drew it again with the old text, so Enter sent it
   again); D2, one draft was shared by every bot. Each bot keeps its own draft across switches; a sent message leaves the box empty. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import '../cards';
import { registered } from '../../core/registry';
import { S } from './model';
import { openBot } from './room';

beforeAll(async () => {
  vi.stubGlobal('ResizeObserver', class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } });
  (Element.prototype as unknown as { animate: unknown }).animate ??= function () { return { cancel() { /* jsdom */ }, finished: Promise.resolve() }; };
  (Element.prototype as unknown as { scrollTo: unknown }).scrollTo ??= function () { /* jsdom */ };
  await import('./index');
});
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  setProvider(createMockProvider({ simulate: false }));
  document.body.replaceChildren();
  const list = document.createElement('div'), view = document.createElement('div'); document.body.append(list, view);
  registered('bots-list')!.mount(list); registered('bots')!.mount(view);
});
const box = (): HTMLElement => document.querySelector<HTMLElement>('.bt-composer .k7-composer__text') as HTMLElement;
const type = (t: string): void => { const b = box(); b.textContent = t; b.dispatchEvent(new Event('input', { bubbles: true })); };

describe('a bot\'s composer', () => {
  it('is empty after Send, and Enter again sends nothing (D1)', () => {
    const [a] = data().bots.snapshot().bots;
    openBot(a!.id);
    const sent = vi.spyOn(data().bots, 'send');
    type('hello there');
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(sent).toHaveBeenCalledTimes(1);
    expect(box().textContent).toBe('');
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(sent).toHaveBeenCalledTimes(1);
  });
  it('keeps a draft per bot across switches (D2)', () => {
    const [a, b] = data().bots.snapshot().bots;
    openBot(a!.id); type('for a');
    openBot(b!.id);
    expect(box().textContent).toBe('');
    type('for b');
    openBot(a!.id);
    expect(box().textContent).toBe('for a');
    openBot(b!.id);
    expect(box().textContent).toBe('for b');
    expect(S.sel).toBe(b!.id);
  });
});
