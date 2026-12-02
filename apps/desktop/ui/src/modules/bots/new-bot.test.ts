// @vitest-environment jsdom
/* New bot on the mock provider (no side calls: the fixed cards and the template): no form, the bot made at once with a rolled name and a
   random look, the interview's cards, the description written, and a bot left untouched removed. The live provider's side calls are
   live-bots.test.ts's. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import '../cards';
import { S } from './model';
import { flowForTests, leaveFresh, NEW, openNew } from './new-bot';
import { openBot } from './room';
import { registered } from '../../core/registry';
import './index';
import { NAME_POOL } from './names';

const q = <T extends HTMLElement>(sel: string): T => { const n = document.querySelector<T>(sel); if (!n) throw new Error('missing ' + sel); return n; };
const tick = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(100); for (let i = 0; i < 6; i++) await Promise.resolve(); };
const choose = async (label: string): Promise<void> => {
  const cards = [...document.querySelectorAll<HTMLElement>('.bt-iv [data-iv]:not([data-state="answered"])')];
  const c = [...(cards[cards.length - 1]?.querySelectorAll<HTMLElement>('.k7-ask__choice') ?? [])].find((x) => x.querySelector('.k7-ask__label')?.textContent === label);
  if (!c) throw new Error('no choice ' + label);
  c.click(); await tick();
};

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } });
});
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.useFakeTimers();
  Element.prototype.animate = (() => ({ cancel: () => undefined })) as unknown as Element['animate'];
  Element.prototype.scrollTo = (() => undefined) as Element['scrollTo'];
  setProvider(createMockProvider({ simulate: false }));
  S.bots = []; S.rows.clear(); S.draftRow = null; S.view = 'bot'; S.sel = null; S.fresh = null; S.creating = false; S.draft = null;
  document.body.replaceChildren();
  const list = document.createElement('div'), root = document.createElement('div');
  document.body.append(list, root);
  registered('bots-list')?.mount(list); registered('bots')?.mount(root);
});
afterEach(() => { vi.useRealTimers(); });

describe('New bot: no form, the bot made at once', () => {
  it('a name from the list and a look no other bot wears; its chat opens on its head, greeting and first card', async () => {
    const taken = new Set(data().bots.snapshot().bots.map((b) => b.shape + b.color));
    openNew();
    const f = flowForTests();
    expect(NAME_POOL).toContain(f?.name);
    expect(taken.has((f?.shape ?? '') + (f?.color ?? ''))).toBe(false);
    expect(q('.bt-iv [data-iv-name]').textContent).toBe(f?.name);
    expect(document.querySelector('[data-new-name], [data-go], [data-templates]')).toBeNull();
    await tick();
    const id = S.sel as string;
    expect(id).not.toBe(NEW);
    expect(data().bots.snapshot().bots.find((b) => b.id === id)?.name).toBe(f?.name);
    expect(document.querySelectorAll('[data-value="__draft"]')).toHaveLength(0);
    expect(document.querySelectorAll('.bt-rows [data-value="' + id + '"]')).toHaveLength(1);
  });
  it('the composer is focused', async () => {
    openNew(); await tick();
    expect(document.activeElement?.closest('.bt-composer')).toBeTruthy();
  });
  it('with no side calls the fixed cards follow, and the template is saved as its description, 8 words at most', async () => {
    openNew(); await tick();
    const id = S.sel as string;
    await choose('Code and reviews');
    expect(q('.bt-iv [data-iv="0"]').dataset['state']).toBe('answered');
    expect(q('.bt-iv [data-iv="1"] .k7-ask__title').textContent).toBe('What kind of code work?');
    await choose('Fixing bugs');
    expect(q('.bt-iv [data-iv="2"] .k7-ask__title').textContent).toBe('What tone should I use?');
    await choose('Short and direct');
    const b = data().bots.snapshot().bots.find((x) => x.id === id);
    expect(b?.role).toBeTruthy();
    expect(flowForTests()?.written?.description).toBe('Helps with code and reviews');
    expect((flowForTests()?.written?.description ?? '').split(' ').length).toBeLessThanOrEqual(8);
    expect(document.querySelectorAll('.bt-iv [data-state="answered"]')).toHaveLength(3);
  });
  it('left untouched, it is gone: no row, nothing archived', async () => {
    openNew(); await tick();
    const id = S.sel as string;
    const other = S.bots.find((b) => b.id !== id)?.id as string;
    openBot(other); await tick();
    expect(data().bots.snapshot().bots.some((b) => b.id === id)).toBe(false);
    expect(data().bots.archived.get().some((a) => a.was === id)).toBe(false);
    expect(document.querySelectorAll('.bt-rows [data-value="' + id + '"], [data-value="__draft"]')).toHaveLength(0);
  });
  it('a bot that is slow to arrive stays when its first card was answered and the person left before it came', async () => {
    const bots = data().bots, real = bots.create.bind(bots), made: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((ok) => { release = ok; });
    (bots as { admin?: unknown }).admin = {
      models: () => ['sonnet 5.5'], planCreate: () => ({ model: 'sonnet 5.5' }),
      create: async (d: Parameters<typeof real>[0]) => { await gate; const b = real(d); made.push(b.id); return b; },
      remove: async (id: string) => { await bots.discard?.(id); }
    };
    openNew(); await tick();
    await choose('Code and reviews');
    leaveFresh();   /* another tab */
    openNew(); await tick();   /* and another New bot, the first one still on its way */
    release(); await tick(); await tick();
    expect(made.length).toBeGreaterThan(0);
    expect(bots.snapshot().bots.some((b) => b.id === made[0])).toBe(true);   /* the answered one is not discarded */
    (bots as { admin?: unknown }).admin = undefined;
  });
  it('a second New bot replaces an untouched first one, and draws its own chat', async () => {
    openNew(); await tick();
    const first = S.sel as string, name1 = flowForTests()?.name;
    openNew(); await tick();
    expect(data().bots.snapshot().bots.some((b) => b.id === first)).toBe(false);
    expect(q('.bt-iv [data-iv-name]').textContent).toBe(flowForTests()?.name);
    expect(flowForTests()?.name).not.toBe(undefined);
    void name1;
  });
  it('the head’s orb rolls another look in place; the row and the bot follow', async () => {
    openNew(); await tick();
    const orb = q('.bt-iv-head orb-avatar');
    const was = String(orb.getAttribute('shape')) + String(orb.getAttribute('color'));
    q('[data-iv-roll]').click();
    expect(q('.bt-iv-head orb-avatar')).toBe(orb);
    expect(String(orb.getAttribute('shape')) + String(orb.getAttribute('color'))).not.toBe(was);
    expect(q('.bt-rows [data-value="' + String(S.sel) + '"] orb-avatar').getAttribute('shape')).toBe(orb.getAttribute('shape'));
    await tick();
    const b = data().bots.snapshot().bots.find((x) => x.id === S.sel);
    expect(b?.shape).toBe(orb.getAttribute('shape'));
  });
});
