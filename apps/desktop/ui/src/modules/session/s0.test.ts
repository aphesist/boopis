// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_MODEL, carefulEntries, launchCanvas, lineEl, watchTyping } from './s0';
import type { LaunchActions, LaunchView } from './s0';

const VIEW: LaunchView = { folder: 'boopis', model: 'sonnet 5.5', effort: 'Default', effortTicks: 3, careful: 'auto_edits', fellBack: false, waiting: [] };
let asked: string[], act: LaunchActions;
const draw = (v: Partial<LaunchView>): HTMLElement => { const c = launchCanvas({ ...VIEW, ...v }, act); document.body.replaceChildren(c); return c; };
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  asked = [];
  act = { folder: () => { asked.push('folder'); }, model: () => { asked.push('model'); }, effort: () => { asked.push('effort'); }, careful: () => { asked.push('careful'); }, signin: (lab) => { asked.push('signin:' + lab); } };
});

describe('no model is signed in (board S37)', () => {
  it('the canvas says so kindly and offers the sign-ins: Claude, ChatGPT, Gemini, each with its mark, and More', () => {
    const c = draw({ model: null });
    const offer = c.querySelector<HTMLElement>('.k7-block[data-variant="offer"]') as HTMLElement;
    expect(offer.querySelector('.k7-block__say')?.textContent).toBe(NO_MODEL);
    const ways = [...offer.querySelectorAll<HTMLButtonElement>('.k7-block__ways button')];
    expect(ways.map((b) => b.textContent)).toEqual(['Claude', 'ChatGPT', 'Gemini', 'More']);
    expect(ways.slice(0, 3).every((b) => !!b.querySelector('.ui-mm'))).toBe(true);
    expect(ways[3]?.getAttribute('data-variant')).toBe('ghost');
    expect(c.querySelector('[data-launch="model"]')?.textContent).toContain('Choose a model');
    expect(c.querySelector('[data-launch="effort"]')).toBeNull();
  });
  it('a lab goes to that lab\'s sign-in, More to every way; "+ Choose a model" is the launch row\'s own', () => {
    const c = draw({ model: null });
    for (const b of c.querySelectorAll<HTMLElement>('.k7-block__ways button')) b.click();
    c.querySelector<HTMLElement>('[data-launch="model"]')?.click();
    expect(asked).toEqual(['signin:Claude', 'signin:ChatGPT', 'signin:Gemini', 'signin:', 'model']);
  });
  it('with a model signed in the canvas offers nothing of the kind', () => {
    expect(draw({}).querySelector('[data-variant="offer"]')).toBeNull();
  });
});

describe('no folder yet (board S41)', () => {
  it('the canvas asks for one and offers Add a project; nothing about a model is said before there is a folder', () => {
    const c = draw({ folder: null, model: null });
    expect(c.querySelector('.ss-new__h')?.textContent).toBe('Add a folder to start');
    expect([...c.querySelectorAll('.ss-new__launch button')].map((b) => b.textContent)).toEqual(['Add a project']);
    expect(c.querySelector('[data-variant="offer"]')).toBeNull();
    c.querySelector<HTMLElement>('[data-launch="folder"]')?.click();
    expect(asked).toEqual(['folder']);
  });
});

describe('the rewind sheet (6e)', () => {
  const PLAN = { status: 'planned', isolation: 'shared_unchanged', files: [{ path: 'src/a.ts', action: 'restore' }, { path: 'src/b.ts', action: 'delete' }] } as const;
  it('its files are the kit\'s FilesCard, each path with what happens to it', async () => {
    const { rewindBody } = await import('./s0');
    const box = document.createElement('div'); box.innerHTML = rewindBody(PLAN);
    expect([...box.querySelectorAll('.k7-files__row')].map((r) => r.textContent)).toEqual(['src/a.tsput back', 'src/b.tsremoved']);
    expect(box.querySelector('.k7-files__title')?.textContent).toBe('2 files');
  });
  it('where it cannot run, Rewind stays, disabled, and says why in its Tooltip; Cancel closes', async () => {
    const { rewindSheet } = await import('./s0');
    const confirm = vi.fn(), closed = vi.fn();
    const s = rewindSheet({ ...PLAN, status: 'refused', isolation: 'refused', why: 'A shared checkout changed.' }, 'Rewind', { onConfirm: confirm, closed });
    document.body.append(s.el);
    const btns = [...s.el.querySelectorAll<HTMLButtonElement>('.k7-dialog__foot .k7-btn')];
    const rw = btns.find((b) => b.textContent === 'Rewind') as HTMLButtonElement;
    expect(rw.getAttribute('aria-disabled')).toBe('true');
    expect(rw.dataset['tip']).toBe('A shared checkout changed.');
    rw.click();
    expect(confirm).not.toHaveBeenCalled();
    btns.find((b) => b.textContent === 'Cancel')?.click();
    expect(closed).toHaveBeenCalledOnce();
  });
});

describe('a send that failed, and no folder yet', () => {
  it('is a red SystemLine with one sentence and "Add a folder", which opens the picker', async () => {
    const { lineEl } = await import('./s0');
    const opened = vi.fn();
    const n = lineEl({ kind: 'failed', id: 'l1', afterTurn: null, text: 'Choose a folder first.', action: 'folder' }, undefined, opened);
    const line = n.querySelector('[data-kit~="SystemLine"]') as HTMLElement;
    expect(line.getAttribute('data-variant')).toBe('error');
    expect(line.textContent).toContain('Choose a folder first.');
    expect(n.querySelector('[data-kit~="Bubble"], [data-turn]')).toBeNull();
    (n.querySelector('[data-line]') as HTMLElement).click();
    expect(opened).toHaveBeenCalledTimes(1);
  });
  it('the view says a session is drawn (no canvas) once the canvas is put away, and not while the canvas is up', async () => {
    const { mountNew } = await import('./new');
    const { setProvider } = await import('../../data');
    const { createMockProvider } = await import('../../data/mock-provider');
    setProvider(createMockProvider({ simulate: false }));
    const root = document.createElement('div'); document.body.append(root);
    const scr = mountNew(root, { actions: {} as LaunchActions, send: () => false });
    expect(root.hasAttribute('data-drawn'), 'nothing drawn yet: the first run\'s hand-off keeps waiting').toBe(false);
    scr.show({ folder: null, model: 'Smart', effort: null, careful: null, waiting: [] } as unknown as LaunchView);
    expect(root.hasAttribute('data-drawn')).toBe(false);
    scr.hide();
    expect(root.hasAttribute('data-drawn'), 'a session is in front of the canvas').toBe(true);
    scr.show({ folder: null, model: 'Smart', effort: null, careful: null, waiting: [] } as unknown as LaunchView);
    expect(root.hasAttribute('data-drawn')).toBe(false);
  });
  it('the new session\'s composer keeps the text when the send is refused for want of a folder', async () => {
    const { mountNew } = await import('./new');
    const { setProvider } = await import('../../data');
    const { createMockProvider } = await import('../../data/mock-provider');
    setProvider(createMockProvider({ simulate: false }));
    const root = document.createElement('div'); document.body.append(root);
    let calls = 0;
    const scr = mountNew(root, { actions: {} as LaunchActions, send: () => { calls++; return false; } });
    scr.show({ folder: null, model: 'Smart', effort: null, careful: null, waiting: [] } as unknown as LaunchView);
    const t = root.querySelector<HTMLElement>('.k7-composer__text') as HTMLElement;
    t.textContent = 'fix the tests'; t.dispatchEvent(new Event('input', { bubbles: true }));
    t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(calls).toBe(1);
    expect(t.textContent).toBe('fix the tests');
  });
});

it('a message with no model to answer it offers the way to add one', () => {
  const pressed: string[] = [];
  const n = lineEl({ kind: 'failed', id: 'l2', afterTurn: null, text: 'Not sent, as there is no model yet.', action: 'signin' }, undefined, undefined, undefined, undefined, () => { pressed.push('models'); });
  const b = n.querySelector<HTMLElement>('[data-line]');
  expect(b?.textContent).toBe('Add a model');
  b?.click();
  expect(pressed).toEqual(['models']);
});

describe('the new session’s canvas', () => {
  const YES = { ok: true } as const;
  it('its mark sleeps while no model is signed in', () => {
    expect(draw({ model: null }).querySelector('boopis-logo')?.getAttribute('state')).toBe('sleeping');
    expect(draw({}).querySelector('boopis-logo')?.getAttribute('state')).toBeNull();
  });
  it('the hand-off to the bots offers one way on and no other, where nothing counts down', () => {
    expect([...draw({ firstRun: { step: 'handoff', count: null } as never }).querySelectorAll('button')]).toHaveLength(1);
  });
  it('says when a session falls back to Supervised, and why', () => {
    const row = draw({ careful: 'supervised', fellBack: true }).querySelector<HTMLElement>('[data-launch="careful"]');
    expect(row?.textContent).not.toBe(draw({ careful: 'supervised' }).querySelector('[data-launch="careful"]')?.textContent);
    expect(row?.dataset['tip']).toBeTruthy();
  });
  it('a step that cannot be honoured says why and cannot be picked', () => {
    const rows = carefulEntries({ current: 'auto_edits', avail: { supervised: YES, auto_edits: YES, auto: YES, full: { ok: false, why: 'Not in this project.' } } as never });
    expect(rows).toContainEqual(expect.objectContaining({ value: 'full', meaning: 'Not in this project.', disabled: true }));
    expect(rows).toContainEqual(expect.not.objectContaining({ value: 'auto', disabled: true }));
  });
  it('the mark looks at the words as they are typed, and away a while after the last key, at once when they are gone', () => {
    vi.useFakeTimers();
    const canvas = document.createElement('div'), input = document.createElement('div'), looks: unknown[][] = [];
    canvas.innerHTML = '<boopis-logo></boopis-logo>';
    Object.assign(canvas.firstElementChild as Element, { look: (...a: unknown[]) => { looks.push(a); } });
    const off = watchTyping(canvas, input), key = (t: string): void => { input.textContent = t; input.dispatchEvent(new Event('input')); };
    const atRest = (): boolean => looks.at(-1)?.length === 0;
    key('a'); vi.advanceTimersByTime(300); key('ab'); vi.advanceTimersByTime(300);
    expect(looks.length).toBeGreaterThan(0);
    expect(atRest()).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(atRest()).toBe(true);
    key('c');
    expect(atRest()).toBe(false);
    key('');
    expect(atRest()).toBe(true);
    off(); vi.useRealTimers();
  });
});
