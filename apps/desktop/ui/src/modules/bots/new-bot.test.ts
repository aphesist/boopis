// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import '../cards';
import { S } from './model';
import { openNew } from './new-bot';
import { mountView } from './room';
import { NAME_POOL } from './names';
import { drawnColour } from '@boopis/ui';

const q = <T extends HTMLElement>(sel: string): T => { const n = document.querySelector<T>(sel); if (!n) throw new Error('missing ' + sel); return n; };
const alt = (code: string, extra: KeyboardEventInit = {}): KeyboardEvent => new KeyboardEvent('keydown', { key: 'r', code, altKey: true, bubbles: true, cancelable: true, ...extra });

beforeAll(() => {
  /* jsdom has no layout: an observer that never fires is all the form needs */
  vi.stubGlobal('ResizeObserver', class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } });
});
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.useFakeTimers();
  setProvider(createMockProvider({ simulate: false }));
  S.bots = []; S.rows.clear(); S.draftRow = null; S.view = 'bot'; S.sel = null;
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  mountView(root);
  openNew();
});
afterEach(() => { vi.useRealTimers(); });

describe('the new-bot form: names', () => {
  it('has a dice button inside the name field that says what it does, its key in its tooltip (owner test 1, 11)', () => {
    const dice = q('[data-dice]');
    expect(dice.getAttribute('aria-label')).toBe('Roll a name');
    expect(dice.getAttribute('data-tip')).toBe('Roll a name');
    expect(dice.getAttribute('data-kbd')).toBe('alt+R');
    expect(dice.closest('.k7-field__box[data-end]')).toBe(q('[data-new-name]').closest('.k7-field__box'));
    expect(q('[data-new-name]').closest('.k7-field__box')?.querySelector('.k7-kbd'), 'no keycaps in the field').toBeNull();
    expect(dice.getAttribute('aria-keyshortcuts')).toBe('Alt+R');
    expect(dice.querySelector('svg')).toBeTruthy();
    expect(q('[data-new-name]').getAttribute('aria-keyshortcuts')).toBe('Alt+R');
  });
  it('the button is never disabled for want of a name', () => {
    expect(q<HTMLButtonElement>('[data-go]').disabled).toBe(false);
    expect(q('[data-go] .k7-btn__label').textContent).toBe('Create bot');
  });
  it('the dice puts a free name from the list in the field; the button stays "Create bot"', () => {
    q('[data-dice]').click();
    const name = q<HTMLInputElement>('[data-new-name]').value;
    expect(NAME_POOL).toContain(name);
    expect(data().bots.snapshot().bots.map((b) => b.id)).not.toContain(name);
    expect(q('[data-go] .k7-btn__label').textContent).toBe('Create bot');
    expect(S.draft?.name).toBe(name);
  });
  it('alt+R in the name field rolls a name, and the browser does not get the key', () => {
    const input = q<HTMLInputElement>('[data-new-name]');
    const e = alt('KeyR');
    input.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(NAME_POOL).toContain(input.value);
    const before = input.value;
    input.dispatchEvent(alt('KeyR'));
    expect(input.value).not.toBe(before);                    // a reroll never lands on what is in the field
  });
  it('alt+R matches by code (Option+R types a symbol on a Mac) and ignores other chords', () => {
    const input = q<HTMLInputElement>('[data-new-name]');
    input.dispatchEvent(alt('KeyR', { key: '®' }));
    expect(NAME_POOL).toContain(input.value);
    input.value = ''; q('[data-dice]').click(); const rolled = input.value;
    const shifted = alt('KeyR', { shiftKey: true }); input.dispatchEvent(shifted);
    const plain = new KeyboardEvent('keydown', { key: 'r', code: 'KeyR', bubbles: true, cancelable: true }); input.dispatchEvent(plain);
    expect(shifted.defaultPrevented).toBe(false);
    expect(plain.defaultPrevented).toBe(false);
    expect(input.value).toBe(rolled);
  });
  it('an empty name is given one from the list when the bot is created', async () => {
    const before = data().bots.snapshot().bots.length;
    q('[data-go]').click();
    await vi.runAllTimersAsync();
    const after = data().bots.snapshot().bots;
    expect(after.length).toBe(before + 1);
    expect(NAME_POOL).toContain(after[after.length - 1]?.name);
  });
});

/* the name stays as typed; the id is a slug of it, never shown (owner test 1, QA on 0.1.10: "Night shift" became night-shift) */
describe('the new-bot form: names as typed', () => {
  const make = async (name: string): Promise<{ id: string; name: string }> => {
    const input = q<HTMLInputElement>('[data-new-name]');
    input.value = name; input.dispatchEvent(new Event('input'));
    expect(input.value, 'the field keeps what was typed').toBe(name);
    expect(q('[data-go] .k7-btn__label').textContent).toBe('Create bot');
    q('[data-go]').click();
    await vi.runAllTimersAsync();
    const b = data().bots.snapshot().bots.slice(-1)[0]!;
    return { id: b.id, name: b.name };
  };
  it('a name with spaces', async () => { expect(await make('Night shift')).toEqual({ id: 'night-shift', name: 'Night shift' }); });
  it('a 60-character name: whole as the name, a 32-long id with no trailing hyphen', async () => {
    const long = 'Sam the extraordinarily thorough reviewer of pull requests!';
    const r = await make(long);
    expect(r.name).toBe(long);
    expect(r.id.length).toBeLessThanOrEqual(32);
    expect(r.id).not.toMatch(/-$/);
  });
  it('unicode', async () => { expect(await make('Zoë Ångström')).toEqual({ id: 'zoe-angstrom', name: 'Zoë Ångström' }); });
  it('a duplicate name: the same name, the next id', async () => {
    expect((await make('atlas')).id).toBe('atlas-2');
  });
});

/* Create hands off to the bot's chat (owner test 1, 18) */
describe('the new-bot form: Create', () => {
  it('turns the Button busy and locks the form, then opens the new bot\'s chat, the draft row become the real one in place', async () => {
    (Element.prototype as unknown as { animate: unknown }).animate ??= function () { return { cancel() { /* jsdom */ }, finished: Promise.resolve() }; };
    (Element.prototype as unknown as { scrollTo: unknown }).scrollTo ??= function () { /* jsdom */ };
    await import('./index');
    const { registered } = await import('../../core/registry');
    document.body.replaceChildren();
    const list = document.createElement('div'), view = document.createElement('div'); document.body.append(list, view);
    registered('bots-list')!.mount(list); registered('bots')!.mount(view); openNew();
    const input = q<HTMLInputElement>('[data-new-name]');
    input.value = 'Night shift'; input.dispatchEvent(new Event('input'));
    const draft = S.draftRow?.li;
    expect(draft).toBeTruthy();
    q('[data-go]').click();
    const go = q('[data-go]');
    expect(go.getAttribute('aria-busy')).toBe('true');
    expect(input.disabled).toBe(true);
    await vi.runAllTimersAsync();
    expect(S.view).toBe('bot');
    expect(S.sel).toBe('night-shift');
    expect(S.rows.get('night-shift')?.li).toBe(draft);   /* the same node: the draft row became the bot */
    expect(document.querySelectorAll('[data-value="__draft"]').length).toBe(0);
    expect(document.querySelectorAll('.bt-rows [data-value="night-shift"]').length).toBe(1);
  });
  it('a failure brings the Button back as Try again with one short line, and keeps what was typed; nothing is made', async () => {
    const before = data().bots.snapshot().bots.length;
    const spy = vi.spyOn(data().bots, 'create').mockImplementation(() => { throw new Error('It was not made: The profile could not be written: disk full'); });
    const input = q<HTMLInputElement>('[data-new-name]');
    input.value = 'Night shift'; input.dispatchEvent(new Event('input'));
    q('[data-go]').click();
    await vi.runAllTimersAsync();
    expect(q('[data-go]').hasAttribute('aria-busy')).toBe(false);
    expect(q('[data-go] .k7-btn__label').textContent).toBe('Try again');
    expect(q('.bt-new-err').hidden).toBe(false);
    expect(q('.bt-new-err').textContent).toBe('The profile could not be written.');
    expect(input.value).toBe('Night shift');
    expect(input.disabled).toBe(false);
    expect(S.view).toBe('new');
    expect(data().bots.snapshot().bots.length).toBe(before);
    spy.mockRestore();
  });
  it('a slow create keeps the spinner (no success is shown before the provider says so)', async () => {
    let done: (v: { id: string }) => void = () => undefined;
    const spy = vi.spyOn(data().bots, 'create').mockImplementation(() => { throw new Error('unused'); });
    spy.mockRestore();
    const admin = { create: () => new Promise((ok) => { done = ok as typeof done; }), models: () => [], planCreate: () => ({ profile: 'x', folder: null, model: null, notes: [] }) };
    (data().bots as unknown as { admin: unknown }).admin = admin;
    try {
      document.body.replaceChildren(); const root = document.createElement('div'); document.body.append(root); mountView(root); openNew();
      q('[data-go]').click();
      await vi.advanceTimersByTimeAsync(5000);
      expect(q('[data-go]').getAttribute('aria-busy')).toBe('true');
      expect(S.view).toBe('new');
      void done;
    } finally { delete (data().bots as unknown as { admin?: unknown }).admin; }
  });
});

describe('the new-bot form: the dice rolls the look', () => {
  const cur = () => ({ shape: S.draft?.shape, color: S.draft?.color });
  it('changes name, colour and shape, and the preview follows', () => {
    const before = cur(); const orb = q('.bt-stage orb-avatar');
    q('[data-dice]').click();
    const d = S.draft!;
    expect(d.shape !== before.shape || d.color !== before.color).toBe(true);
    expect(orb.getAttribute('shape')).toBe(d.shape);
    expect(orb.getAttribute('color')).toBe(drawnColour(d.color));
  });
  it('the colour swatches show Bone and Ink in the shade the theme draws, and choose the swatch itself', () => {
    const dot = (v: string): string => q('[data-look] [role=radio][data-value="' + v + '"] .k7-swatches__dot').style.background;
    expect(dot('#efece6')).toBe('var(--look-bone, #efece6)');
    expect(dot('#1c1c24')).toBe('var(--look-ink, #1c1c24)');
    q<HTMLElement>('[data-look] [role=radio][data-value="#efece6"]').click();
    expect(S.draft?.color).toBe('#efece6');
  });
  it('a manual pick stays until the next roll', () => {
    [...document.querySelectorAll<HTMLElement>('[role=tab]')].find((t) => t.textContent === 'Shape')!.click();
    q<HTMLElement>('[data-look] [role=radio][data-value=star]').click();
    q<HTMLInputElement>('[data-new-name]').dispatchEvent(new Event('input'));
    q<HTMLTextAreaElement>('textarea').dispatchEvent(new Event('input'));
    expect(S.draft?.shape).toBe('star');
    const colour = S.draft?.color;
    q('[data-dice]').click();
    expect(S.draft?.shape !== 'star' || S.draft?.color !== colour).toBe(true);
  });
  it('has no way to choose eyes', () => {
    expect([...document.querySelectorAll('[role=tab]')].map((t) => t.textContent)).toEqual(['Colour', 'Shape']);
    expect(q('.bt-stage orb-avatar').hasAttribute('eye-shape')).toBe(false);
  });
});
