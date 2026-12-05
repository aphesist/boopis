// @vitest-environment jsdom
/* New bot on the mock provider (no side calls: the fixed cards and the template): the popup first (the orb, the Name, the Look), Create
   making the bot with what was chosen, its chat opening on the head, the greeting and the first card, the description written, and a
   bot left alone staying. The live provider's side calls are live-bots.test.ts's. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import '../cards';
import { S } from './model';
import { flowForTests, leaveFresh, openNew } from './new-bot';
import { openBot } from './room';
import { registered } from '../../core/registry';
import './index';
import { NAME_POOL } from './names';

const q = <T extends HTMLElement>(sel: string): T => { const n = document.querySelector<T>(sel); if (!n) throw new Error('missing ' + sel); return n; };
const tick = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(400); for (let i = 0; i < 6; i++) await Promise.resolve(); };
const choose = async (label: string): Promise<void> => {
  const cards = [...document.querySelectorAll<HTMLElement>('.bt-iv [data-iv]:not([data-state="answered"])')];
  const c = [...(cards[cards.length - 1]?.querySelectorAll<HTMLElement>('.k7-ask__choice') ?? [])].find((x) => x.querySelector('.k7-ask__label')?.textContent === label);
  if (!c) throw new Error('no choice ' + label);
  c.click(); await tick();
};
const nameIn = (): HTMLInputElement => q<HTMLInputElement>('#hx-new-bot [data-new-name]');
const create = (): HTMLElement => q('#hx-new-bot [data-go]');
const popup = (): boolean => !!document.querySelector('#hx-new-bot .k7-dialog');
/** the popup, Create pressed, the bot made and its chat open */
const make = async (name?: string): Promise<string> => {
  openNew();
  if (name !== undefined) { nameIn().value = name; nameIn().dispatchEvent(new Event('input')); }
  create().click(); await tick();
  return S.sel as string;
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
  S.bots = []; S.rows.clear(); S.view = 'bot'; S.sel = null;
  document.body.replaceChildren();
  const list = document.createElement('div'), root = document.createElement('div');
  document.body.append(list, root);
  registered('bots-list')?.mount(list); registered('bots')?.mount(root);
});
afterEach(() => { vi.useRealTimers(); });

describe('New bot: a popup first, then the bot made with what was chosen', () => {
  it('opens a small popup with the orb, a rolled name and a look no other bot wears; nothing is made yet', () => {
    const taken = new Set(data().bots.snapshot().bots.map((b) => b.shape + b.color));
    const count = data().bots.snapshot().bots.length;
    openNew();
    expect(popup()).toBe(true);
    expect(NAME_POOL).toContain(nameIn().value);
    expect(nameIn().maxLength).toBe(60);
    expect(document.activeElement).toBe(nameIn());
    expect(nameIn().selectionStart).toBe(0);
    expect(nameIn().selectionEnd).toBe(nameIn().value.length);
    const orb = q('#hx-new-bot .bt-nb__orb orb-avatar');
    expect(taken.has(String(orb.getAttribute('shape')) + String(orb.getAttribute('color')))).toBe(false);
    expect(document.querySelectorAll('#hx-new-bot orb-avatar:not([static])')).toHaveLength(1);   /* the one orb; the picker's faces are still */
    expect(document.querySelector('#hx-new-bot textarea, #hx-new-bot [data-model-pick]')).toBeNull();   /* no description, no model */
    expect([...document.querySelectorAll('#hx-new-bot .k7-dialog__foot .k7-btn')].map((b) => b.textContent)).toEqual(['Cancel', 'Create']);
    expect(data().bots.snapshot().bots).toHaveLength(count);
    expect(S.log?.querySelector('.bt-iv')).toBeNull();
  });
  it('Create makes the bot as named and looked; the popup leaves and its chat opens on its head, greeting and first card', async () => {
    openNew();
    nameIn().value = 'Maple'; nameIn().dispatchEvent(new Event('input'));
    const was = q('#hx-new-bot .bt-nb__orb orb-avatar');
    const pick = q('#hx-new-bot [data-look-kind="colour"] [role="radio"][aria-checked="false"]');
    const colour = String(pick.dataset['value']);
    pick.click();
    expect(was.getAttribute('color')).toContain(colour);
    create().click(); await tick();
    const id = S.sel as string;
    const b = data().bots.snapshot().bots.find((x) => x.id === id);
    expect(b?.name).toBe('Maple');
    expect(b?.color).toBe(colour);
    expect(popup()).toBe(false);
    expect(q('.bt-iv [data-iv-name]').textContent).toBe('Maple');
    expect(q('.bt-iv').textContent).toContain('Hi, I’m Maple. Let’s figure out how I can help.');
    expect(q('.bt-iv [data-iv="0"] .k7-ask__title').textContent).toBe('What should I help with most?');
    expect(document.querySelectorAll('.bt-rows [data-value="' + id + '"]')).toHaveLength(1);
    expect(document.activeElement?.closest('.bt-composer')).toBeTruthy();
  });
  it('the preview\'s eye colour is said again once the dialog is shown (orb2 reads its var() at draw time: the eyes were the body\'s colour)', () => {
    const writes: boolean[] = [];
    const set = HTMLElement.prototype.setAttribute;
    const spy = vi.spyOn(HTMLElement.prototype, 'setAttribute').mockImplementation(function (this: HTMLElement, k: string, v: string) {
      if (k === 'eye-color' && this.closest('#hx-new-bot')) writes.push(!!this.closest('#hx-new-bot')?.hasAttribute('open'));
      set.call(this, k, v);
    });
    try { openNew(); } finally { spy.mockRestore(); }
    expect(writes.length).toBeGreaterThan(0);
    expect(writes[writes.length - 1]).toBe(true);   /* the last write came with the dialog open */
    expect(q('#hx-new-bot orb-avatar').getAttribute('eye-color')).toMatch(/^var\(--bg-/);
  });
  it('a look change morphs the popup\'s own orb; it is never drawn again', () => {
    openNew();
    const orb = q('#hx-new-bot .bt-nb__orb orb-avatar');
    const was = String(orb.getAttribute('shape')) + String(orb.getAttribute('color'));
    q('[data-look-dice]').click();
    expect(q('#hx-new-bot .bt-nb__orb orb-avatar')).toBe(orb);
    expect(String(orb.getAttribute('shape')) + String(orb.getAttribute('color'))).not.toBe(was);
  });
  it('the orb flies to the chat head: the head\'s own orb animates from the popup\'s place', async () => {
    const calls: Array<{ el: Element; frames: unknown }> = [];
    const done: Array<() => void> = [];
    Element.prototype.animate = function (this: Element, frames: unknown) {
      calls.push({ el: this, frames });
      return { cancel: () => undefined, addEventListener: (ev: string, fn: () => void) => { if (ev === 'finish') done.push(fn); } } as unknown as Animation;
    } as Element['animate'];
    const box = { x: 10, y: 10, left: 10, top: 10, right: 74, bottom: 74, width: 64, height: 64, toJSON: () => ({}) } as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box);
    await make('Maple');
    const head = q('.bt-iv-head .ui-orb');
    const fly = calls.find((c) => c.el === head);
    expect(fly).toBeTruthy();
    expect(head.style.opacity).toBe('');
    const lifted = q('.bt-iv-head');
    expect(lifted.style.zIndex).toBe('2');   /* it flies over the greeting and the card, not behind them */
    for (const f of done) f();
    expect(lifted.style.zIndex).toBe('');
  });
  it('a taken name says so under the field and Create cannot be pressed; no name, the same', async () => {
    const taken = data().bots.snapshot().bots[0]?.name as string;
    const count = data().bots.snapshot().bots.length;
    openNew();
    nameIn().value = taken; nameIn().dispatchEvent(new Event('input'));
    expect(q('#hx-new-bot .k7-field__error').textContent).toBe('That name is taken.');
    expect(q('#hx-new-bot .k7-field__error').hidden).toBe(false);
    expect(create().getAttribute('aria-disabled')).toBe('true');
    create().click(); await tick();
    expect(data().bots.snapshot().bots).toHaveLength(count);
    expect(popup()).toBe(true);
    nameIn().value = ' '; nameIn().dispatchEvent(new Event('input'));
    expect(create().getAttribute('aria-disabled')).toBe('true');
    expect(q('#hx-new-bot .k7-field__error').hidden).toBe(true);
    nameIn().value = 'Maple'; nameIn().dispatchEvent(new Event('input'));
    expect(create().hasAttribute('aria-disabled')).toBe(false);
  });
  it('the dice and Alt+R roll another name', () => {
    openNew();
    const first = nameIn().value;
    q('#hx-new-bot [data-dice]').click();
    expect(nameIn().value).not.toBe(first);
    const second = nameIn().value;
    nameIn().dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', altKey: true, bubbles: true }));
    expect(nameIn().value).not.toBe(second);
    expect(NAME_POOL).toContain(nameIn().value);
  });
  it('Enter creates', async () => {
    openNew();
    nameIn().value = 'Maple';
    nameIn().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await tick();
    expect(data().bots.snapshot().bots.some((b) => b.name === 'Maple')).toBe(true);
  });
  it('Cancel and Esc make nothing', async () => {
    const count = data().bots.snapshot().bots.length;
    openNew();
    q('#hx-new-bot [data-cancel]').click(); await tick();
    expect(popup()).toBe(false);
    openNew();
    q('#hx-new-bot').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    expect(popup()).toBe(false);
    expect(data().bots.snapshot().bots).toHaveLength(count);
    expect(S.log?.querySelector('.bt-iv')).toBeNull();
    expect(flowForTests()).toBeNull();
  });
  it('while the bot is made Create keeps its place, busy, and the fields are locked; Cancel waits', async () => {
    const bots = data().bots;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((ok) => { release = ok; });
    (bots as { admin?: unknown }).admin = { models: () => ['sonnet 5.5'], planCreate: () => ({ model: 'sonnet 5.5' }), create: async (d: Parameters<typeof bots.create>[0]) => { await gate; return bots.create(d); } };
    openNew(); create().click(); await tick();
    expect(create().hasAttribute('data-busy')).toBe(true);
    expect(create().getAttribute('aria-disabled')).toBe('true');
    expect(nameIn().readOnly).toBe(true);
    expect(q('#hx-new-bot [data-look]').hasAttribute('inert')).toBe(true);
    expect(q('#hx-new-bot .bt-nb__orb orb-avatar').getAttribute('reaction')).toBe('compute');   /* the bot's orb works while it is made */
    q('#hx-new-bot [data-cancel]').click(); await tick();
    expect(popup()).toBe(true);
    release(); await tick();
    expect(popup()).toBe(false);
    expect(S.log?.querySelector('.bt-iv')).toBeTruthy();
    expect(q('.bt-iv-head orb-avatar').getAttribute('reaction')).toBe('happy');   /* made: happy for 4.2 s, then at rest */
    await vi.advanceTimersByTimeAsync(4300);
    expect(q('.bt-iv-head orb-avatar').getAttribute('reaction')).toBe('pose');   /* at rest at the home */
    (bots as { admin?: unknown }).admin = undefined;
  });
  it('a failure keeps the popup with one red line and Try again; nothing is made; the fields are open again', async () => {
    const bots = data().bots;
    let fail = true;
    (bots as { admin?: unknown }).admin = { models: () => ['sonnet 5.5'], planCreate: () => ({ model: 'sonnet 5.5' }), create: async (d: Parameters<typeof bots.create>[0]) => { if (fail) throw new Error('The engine is not running.'); return bots.create(d); } };
    const count = bots.snapshot().bots.length;
    openNew(); nameIn().value = 'Maple'; nameIn().dispatchEvent(new Event('input'));
    create().click(); await tick();
    expect(popup()).toBe(true);
    expect(q('#hx-new-bot .bt-nb__fail').textContent).toBe('The engine is not running.');
    expect(q('#hx-new-bot .bt-nb__fail').hidden).toBe(false);
    expect(create().textContent).toBe('Try again');
    expect(create().hasAttribute('data-busy')).toBe(false);
    expect(nameIn().readOnly).toBe(false);
    expect(nameIn().value).toBe('Maple');
    expect(bots.snapshot().bots).toHaveLength(count);
    fail = false;
    create().click(); await tick();
    expect(popup()).toBe(false);
    expect(bots.snapshot().bots.some((b) => b.name === 'Maple')).toBe(true);
    (bots as { admin?: unknown }).admin = undefined;
  });
  it('with no side calls the fixed cards follow, and the template is saved as its description, 8 words at most', async () => {
    const id = await make();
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
  it('left before an answer, the bot stays: the person named it', async () => {
    const id = await make('Maple');
    const other = S.bots.find((b) => b.id !== id)?.id as string;
    openBot(other); await tick();
    expect(data().bots.snapshot().bots.some((b) => b.id === id)).toBe(true);
    expect(document.querySelectorAll('.bt-rows [data-value="' + id + '"]')).toHaveLength(1);
    expect(flowForTests()).toBeNull();
    leaveFresh();
  });
  it('a second New bot starts its own chat; the first one stays', async () => {
    const first = await make('Maple');
    const second = await make('Birch');
    expect(second).not.toBe(first);
    expect(data().bots.snapshot().bots.some((b) => b.id === first)).toBe(true);
    expect(q('.bt-iv [data-iv-name]').textContent).toBe('Birch');
  });
  it('the head’s orb rolls another look in place; the row and the bot follow', async () => {
    await make();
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
