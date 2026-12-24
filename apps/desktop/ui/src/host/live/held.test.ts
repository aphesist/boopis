// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { actionFrom, parkedFrom, parkedSource, planFrom, progressFrom, resultFrom, successorFrom, teamPlansSource } from './held';
import type { HeldDeps } from './held';

const PLAN = { plan_hash: 'a'.repeat(64), title: 'a crew', reason: 'why', actions: [{ mark: '+', target: 'kai', what: 'reviews' }], problems: ['no model'], notes: [], state: 'proposed', permanent: true, undoes: null, words: null, report: null, created_at: 't', expires_at: null };
const deps = (o: Partial<HeldDeps> = {}): HeldDeps => ({
  plansList: vi.fn(() => Promise.resolve({ plans: [{ plan_hash: PLAN.plan_hash }] })), planGet: vi.fn(() => Promise.resolve(PLAN)), planApply: vi.fn(() => Promise.resolve({ ...PLAN, state: 'applied' })),
  planReject: vi.fn(() => Promise.resolve({ ...PLAN, state: 'rejected' })), planUndo: vi.fn(() => Promise.resolve({ ...PLAN, plan_hash: 'b'.repeat(64), undoes: PLAN.plan_hash })),
  onPlansChanged: vi.fn(() => Promise.resolve(() => undefined)), parkedList: vi.fn(() => Promise.resolve({ parked: [{ id: 'p', bot: 'kai', summary: 'Run a command · git push', action: 'git push --force', rules: [{ id: 'r', text: 'Ask first' }], choices: ['once', 'always', 'deny'] }] })),
  parkedAnswer: vi.fn(() => Promise.resolve({ state: 'rerun', draft_id: 'x_1' })), onFront: vi.fn(() => () => undefined), ...o
});

describe('a team plan', () => {
  it('reads the host\'s plan; the house bot proposes it when the host does not say', () => {
    expect(planFrom(PLAN)).toMatchObject({ hash: PLAN.plan_hash, actions: [{ mark: '+', target: 'kai', what: 'reviews' }], problems: ['no model'], permanent: true, bot: 'boopis', state: 'proposed' });
    expect(planFrom({})).toBeNull();
  });
  it('lists each plan whole, applies by the hold, rejects with words, undoes', async () => {
    const d = deps(), src = teamPlansSource(d);
    expect((await src.list())[0]?.hash).toBe(PLAN.plan_hash);
    expect((await src.apply(PLAN.plan_hash)).state).toBe('applied');
    await src.reject(PLAN.plan_hash, '  leave iris out ');
    expect(d.planReject).toHaveBeenCalledWith(PLAN.plan_hash, 'leave iris out');
    await src.reject(PLAN.plan_hash, '');
    expect(d.planReject).toHaveBeenLastCalledWith(PLAN.plan_hash, null);
    expect((await src.undo(PLAN.plan_hash)).undoes).toBe(PLAN.plan_hash);
  });
  it('a refusal is a sentence', async () => {
    const src = teamPlansSource(deps({ planApply: () => Promise.reject({ code: 'hx.team.plan_stale', message: 'The team changed.' }) }));
    await expect(src.apply(PLAN.plan_hash)).rejects.toThrow('The team changed.');
  });
});

describe('a parked step', () => {
  it('its rule and its tool; never its arguments', async () => {
    const s = (await parkedSource(deps()).list())[0];
    expect(s).toEqual({ id: 'p', bot: 'kai', rule: 'Ask first', tool: 'Run a command · git push', at: '', expiresAt: null, choices: ['once', 'always', 'deny'] });
    expect(JSON.stringify(s)).not.toContain('--force');
    expect(parkedFrom({})).toBeNull();
  });
  it('answers, and says whether a draft exception was kept', async () => {
    const d = deps();
    expect(await parkedSource(d).answer('p', 'always')).toEqual({ state: 'rerun', draftId: 'x_1' });
    expect(d.parkedAnswer).toHaveBeenCalledWith('p', 'always');
  });
});

const REPORT = {
  summary: 'Made kai. pixel could not be made.', made: 1, failed: 1, skipped: 1, warnings: ['bot kai: the skill papercraft is not installed'],
  done: [
    { id: 'a0', name: 'kai', kind: 'create_bot', state: 'made', mark: '+', target: 'bot kai', what: 'new', result: 'ok', took_ms: 4100 },
    { id: 'a1', name: 'pixel', kind: 'create_bot', state: 'failed', mark: '+', target: 'bot pixel', what: 'new', result: 'failed', error: 'pixel could not be made.', took_ms: 900 },
    { id: 'a2', name: 'pixel', kind: 'add_connector', state: 'skipped', mark: '+', target: 'bot pixel', what: 'connector', result: 'skipped', error: 'pixel was not made.', took_ms: 0 }
  ]
};
const LOOK = { shape: 'drop', color: '#4fc9a8' };
const CARD = {
  ...PLAN, state: 'failed', retry_of: null, successor: null, kept: [{ name: 'iris', look: { shape: 'star', color: '#f5a337' } }], report: REPORT,
  actions: [
    { id: 'a0', mark: '+', target: 'bot kai', what: 'new', kind: 'create_bot', name: 'kai', look: LOOK, state: 'made' },
    { id: 'a1', mark: '+', target: 'bot pixel', what: 'new', kind: 'create_bot', name: 'pixel', look: { shape: 'circle', color: '#3b82f6' }, state: 'failed', reason: 'pixel could not be made.' }
  ]
};

describe('a plan with its bots, its progress and its report', () => {
  it('every action carries its name and its look, and where the apply has got to', () => {
    const p = planFrom(CARD);
    expect(p?.actions[0]).toEqual({ mark: '+', target: 'bot kai', what: 'new', id: 'a0', kind: 'create_bot', name: 'kai', look: LOOK, state: 'made' });
    expect(p?.actions[1]).toMatchObject({ name: 'pixel', look: { shape: 'circle', color: '#3b82f6' }, state: 'failed', reason: 'pixel could not be made.' });
    expect(p?.kept).toEqual([{ name: 'iris', look: { shape: 'star', color: '#f5a337' } }]);
  });
  it('a look with half missing, and a state it does not know, are left out, not made up', () => {
    expect(actionFrom({ mark: '+', target: 'bot kai', what: 'new', look: { shape: 'drop' }, state: 'dancing' })).toEqual({ mark: '+', target: 'bot kai', what: 'new' });
    expect(planFrom({ ...PLAN, kept: [{ look: LOOK }] })).not.toHaveProperty('kept');
  });
  it('the report is kept: its one line is what a card says, and each action\'s result is there', () => {
    const p = planFrom(CARD);
    expect(p?.report).toBe('Made kai. pixel could not be made.');
    expect(p?.result).toEqual({
      summary: 'Made kai. pixel could not be made.', made: 1, failed: 1, skipped: 1, warnings: ['bot kai: the skill papercraft is not installed'],
      done: [
        { id: 'a0', name: 'kai', kind: 'create_bot', state: 'made', target: 'bot kai', tookMs: 4100 },
        { id: 'a1', name: 'pixel', kind: 'create_bot', state: 'failed', target: 'bot pixel', reason: 'pixel could not be made.', tookMs: 900 },
        { id: 'a2', name: 'pixel', kind: 'add_connector', state: 'skipped', target: 'bot pixel', reason: 'pixel was not made.', tookMs: 0 }
      ]
    });
  });
  it('a report with no line of its own still says why the first action failed (it is never dropped)', () => {
    const { summary: _s, ...bare } = REPORT;
    expect(planFrom({ ...CARD, report: bare })?.report).toBe('pixel could not be made.');
    expect(planFrom({ ...CARD, report: 'boopis closed before it was made.' })?.report).toBe('boopis closed before it was made.');
    expect(planFrom({ ...CARD, report: null })).toMatchObject({ report: null });
    expect(resultFrom('words')).toBeNull();
  });
  it('a plan being applied is `applying`; a retry\'s links are read', () => {
    expect(planFrom({ ...CARD, state: 'applying', report: null })?.state).toBe('applying');
    expect(planFrom({ ...CARD, successor: 'b'.repeat(64) })?.successor).toBe('b'.repeat(64));
    expect(planFrom({ ...CARD, state: 'applied', retry_of: PLAN.plan_hash })?.retryOf).toBe(PLAN.plan_hash);
    expect(planFrom({ ...CARD, nothing_left: true })?.nothingLeft).toBe(true);
    expect(planFrom(PLAN)).not.toHaveProperty('retryOf');
  });
  it('the events are read into the seam\'s shapes', () => {
    expect(progressFrom({ plan_hash: 'h', id: 'a1', action: 1, target: 'bot pixel', name: 'pixel', state: 'failed', reason: 'pixel could not be made.' })).toEqual({ hash: 'h', id: 'a1', index: 1, target: 'bot pixel', name: 'pixel', state: 'failed', reason: 'pixel could not be made.' });
    expect(progressFrom({ plan_hash: 'h', id: 'a0', action: 0, target: 'bot kai', name: null, state: 'making', reason: null })).toEqual({ hash: 'h', id: 'a0', index: 0, target: 'bot kai', state: 'making' });
    expect(progressFrom({ plan_hash: 'h', id: 'a0', state: 'sleeping' })).toBeNull();
    expect(successorFrom({ plan_hash: 'b', retry_of: 'a' })).toEqual({ hash: 'b', retryOf: 'a' });
    expect(successorFrom({ plan_hash: 'b' })).toBeNull();
  });
});

describe('a failed plan tried again, and an apply followed as it goes', () => {
  it('retries by the hold and resolves with the plan that did the work', async () => {
    const next = { ...CARD, plan_hash: 'b'.repeat(64), state: 'applied', retry_of: PLAN.plan_hash, report: { ...REPORT, summary: 'Made pixel.', failed: 0, skipped: 0, done: [] } };
    const d = deps({ planRetry: vi.fn(() => Promise.resolve(next)) });
    const done = await teamPlansSource(d).retry!(PLAN.plan_hash);
    expect(d.planRetry).toHaveBeenCalledWith(PLAN.plan_hash);
    expect(done).toMatchObject({ hash: 'b'.repeat(64), state: 'applied', retryOf: PLAN.plan_hash, report: 'Made pixel.' });
  });
  it('a plan that did not fail is a sentence, not a hang', async () => {
    const d = deps({ planRetry: () => Promise.reject({ code: 'hx.team.plan_not_open', message: 'Only a plan that failed can be tried again.' }) });
    await expect(teamPlansSource(d).retry!(PLAN.plan_hash)).rejects.toThrow('Only a plan that failed can be tried again.');
  });
  it('retry, progress and successors are there only where the host has them', () => {
    const src = teamPlansSource(deps());
    expect(src.retry).toBeUndefined();
    expect(src.progress).toBeUndefined();
    expect(src.successors).toBeUndefined();
  });
  it('listens to the host once for everyone, tells each step, and stops with the last listener', async () => {
    let send: ((e: Record<string, unknown>) => void) | null = null;
    const stop = vi.fn();
    const on = vi.fn((cb: (e: Record<string, unknown>) => void) => { send = cb; return Promise.resolve(stop); });
    const src = teamPlansSource(deps({ onPlanProgress: on }));
    const a: unknown[] = [], b: unknown[] = [];
    const offA = src.progress!((e) => { a.push(e.state); }), offB = src.progress!((e) => { b.push(e.state); });
    expect(on).toHaveBeenCalledOnce();
    send!({ plan_hash: 'h', id: 'a0', action: 0, target: 'bot kai', name: 'kai', state: 'making', reason: null });
    send!({ plan_hash: 'h', id: 'a0', action: 0, target: 'bot kai', name: 'kai', state: 'made', reason: null });
    send!({ plan_hash: 'h', id: 'a9', state: 'not-a-state' });
    expect(a).toEqual(['making', 'made']);
    expect(b).toEqual(['making', 'made']);
    offA();
    await Promise.resolve();
    expect(stop).not.toHaveBeenCalled();
    offB();
    await Promise.resolve(); await Promise.resolve();
    expect(stop).toHaveBeenCalledOnce();
  });
  it('tells the plan to follow when a retry becomes another plan', () => {
    let send: ((e: Record<string, unknown>) => void) | null = null;
    const src = teamPlansSource(deps({ onPlanSuccessor: (cb) => { send = cb; return Promise.resolve(() => undefined); } }));
    const got: unknown[] = [];
    src.successors!((e) => { got.push(e); });
    send!({ plan_hash: 'b'.repeat(64), retry_of: PLAN.plan_hash });
    expect(got).toEqual([{ hash: 'b'.repeat(64), retryOf: PLAN.plan_hash }]);
  });
});

describe('what the host said that this app does not know', () => {
  it('a result in a new state is shown as failed, never as made', () => {
    expect(resultFrom({ done: [{ id: 'a0', state: 'half_done' }] })?.done[0]?.state).toBe('failed');
  });
});

describe('the steps that wait, while they are on screen', () => {
  it('are read again when the window comes to the front and as time passes, and no more once they are gone', () => {
    vi.useFakeTimers();
    try {
      let front: () => void = () => undefined, off = 0, told = 0;
      const stop = parkedSource(deps({ onFront: (cb) => { front = cb; return () => { off++; }; } })).subscribe(() => { told++; });
      front();
      expect(told).toBe(1);
      vi.advanceTimersByTime(10 * 60_000);
      expect(told).toBeGreaterThan(1);
      stop();
      const was = told;
      vi.advanceTimersByTime(10 * 60_000);
      expect([told, off]).toEqual([was, 1]);
    } finally { vi.useRealTimers(); }
  });
});
