// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '@boopis/ui';
import { setProvider } from '../../data';
import type { ChildTask, DataProvider, Step } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { store } from '../../data/store';
import { childRow } from './children';
import { openCarefulFor, openFolder } from './launch';
import { triggerHint } from './triggers';
import { stepRows } from './turn';

const OK = { ok: true }, all = { supervised: OK, auto_edits: OK, auto: OK, full: OK };
const provide = (controls: object, files: object = {}): void => {
  const p = createMockProvider({ simulate: false });
  setProvider({ ...p, files: { ...p.files, ...files }, sessionControls: { ...p.sessionControls, launch: store({ folder: '/w', careful: 'auto_edits', effort: null, fellBack: false }), capabilities: store({ launch: { efforts: [], careful: all }, session: { changeModel: { ok: false }, changeCareful: all } }), ...controls } } as unknown as DataProvider);
};
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 20); });
beforeEach(() => { kit.notifyReset(); vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); document.body.innerHTML = '<div id="hx-app"><button></button></div>'; });
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

describe('a change the engine refused', () => {
  it('of how careful is said, with its reason', async () => {
    provide({ setCareful: () => Promise.resolve('Not while it is running.') });
    openCarefulFor(document.querySelector('button') as HTMLElement, 'below');
    document.querySelector<HTMLElement>('.k7-menu [data-value="full"]')?.click(); await tick();
    expect(document.body.textContent).toContain('Not while it is running.');
  });
  it('of the folder is said, and it is no choice', async () => {
    provide({ pickFolder: () => Promise.resolve('/etc'), setLaunch: () => 'That folder cannot be used.' });
    expect(await openFolder()).toBe(false);
    expect(document.body.textContent).toContain('That folder cannot be used.');
  });
});

describe('what the composer promises', () => {
  it('is only the lists there are: commands where the engine has them, files once the session has started', () => {
    const lists = { complete: () => Promise.resolve({ items: [] }), slash: () => Promise.resolve({ items: [] }) };
    provide({}, lists);
    const started = triggerHint(true), fresh = triggerHint(false);
    expect(fresh).not.toBe(started);
    provide({}, { ...lists, slash: undefined });
    expect(triggerHint(true).length).toBeLessThan(started.length);
    expect(triggerHint(true)).not.toContain('/');
    provide({}, { ...lists, complete: undefined });
    expect(triggerHint(true)).toBe(fresh);
  });
});

describe('what a turn shows of its work', () => {
  it('counts no lines of a change that was refused, and says why it never ran', () => {
    const step = (o: Partial<Step>): Step => ({ title: 'patch', mono: true, time: '', meta: ['dock.css'], ...o } as Step);
    const text = (s: Step): string => String(stepRows({ steps: [s], status: 'done' } as never, () => [17, 4])[0]?.text);
    expect(text(step({}))).toContain('17');
    expect(text(step({ kind: 'refused', why: 'You said no.' } as never))).not.toContain('17');
    expect(text(step({ kind: 'refused', why: 'You said no.' } as never))).toContain('You said no.');
  });
  it('a report that was cut when it was saved is never passed off as the whole of it', () => {
    const task = (cut: boolean): ChildTask => ({ id: 't', subagentId: 's', childSession: '', index: 0, goal: 'Review', model: 'haiku 5.5', status: 'done', startedAt: 0, seconds: 3, summary: 'Two errors', cut } as ChildTask);
    const note = (cut: boolean): string => String(childRow(task(cut), { col: () => null, now: () => 0, stop: undefined, transcript: undefined } as never).note);
    expect(note(false)).toBe('Two errors');
    expect(note(true)).toMatch(/^Two errors.+/);
  });
});
