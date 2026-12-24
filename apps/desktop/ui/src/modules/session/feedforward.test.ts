import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReadMark, ReadRequest, ReadResult } from '../../data';
import { catalogSource } from '../../data/feedforward-catalog';
import { DECISIONS } from '../../data/mock-data';
import { readsHere } from '../../core/settings';
import type { FeedforwardPrefs } from '../../core/settings';
import { TIMING, costAssume, editOf, makeReader, reanchor } from './feedforward';
import type { ReaderDeps } from './feedforward';

const DRAFT = 'refactor the billing helpers and ship it';
const mark = (text: string, over: Partial<ReadMark> = {}, draft = DRAFT): ReadMark => ({
  id: 'm-' + text, at: draft.indexOf(text), text, kind: 'ambiguous', reading: 'Read as', question: 'Which ' + text + '?',
  options: [{ value: 'a', label: 'first ' + text, desc: '' }, { value: 'b', label: 'second ' + text, desc: '' }], guess: 'a', free: false, ...over
});
const answer = (req: ReadRequest, marks: ReadMark[], over: Partial<ReadResult> = {}): ReadResult => ({ rev: req.rev, stale: false, marks, assumptions: [], level: null, ...over });

function harness(over: Partial<ReaderDeps> = {}) {
  const calls: Array<{ req: ReadRequest; resolve: (r: ReadResult) => void; reject: (e: unknown) => void }> = [];
  let changed = 0, on = true, busy = false, n = 0;
  const r = makeReader({
    read: (req) => new Promise<ReadResult>((resolve, reject) => { calls.push({ req, resolve, reject }); }),
    on: () => on, answering: () => ({ provider: 'p', model: 'm' }), sessionId: () => 's1', governed: () => true, busy: () => busy,
    changed: () => { changed++; }, newId: () => 'draft-' + (++n), ...over
  });
  return { r, calls, changes: () => changed, set: (o: { on?: boolean; busy?: boolean }) => { if (o.on !== undefined) on = o.on; if (o.busy !== undefined) busy = o.busy; } };
}
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('feedforward: when a draft is read (section 4)', () => {
  it('reads 600 ms after a word ends, and 1,200 ms after a keystroke inside one', () => {
    const h = harness();
    h.r.input('refactor the billing ', 21);
    vi.advanceTimersByTime(TIMING.afterWord - 1);
    expect(h.calls).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(h.calls).toHaveLength(1);
    const g = harness();
    g.r.input('refactor the billin', 19);
    vi.advanceTimersByTime(TIMING.afterWord);
    expect(g.calls).toHaveLength(0);
    vi.advanceTimersByTime(TIMING.afterKey - TIMING.afterWord);
    expect(g.calls).toHaveLength(1);
  });

  it('each keystroke starts the wait again', () => {
    const h = harness();
    h.r.input('refactor the bill', 17);
    vi.advanceTimersByTime(1000);
    h.r.input('refactor the billi', 18);
    vi.advanceTimersByTime(1000);
    expect(h.calls).toHaveLength(0);
    vi.advanceTimersByTime(200);
    expect(h.calls.map((c) => c.req.draft)).toEqual(['refactor the billi']);
  });

  it('never reads a short draft, while an input method composes, with no model to answer, or when it is off', () => {
    const h = harness();
    h.r.input('fix it now', 10);
    vi.advanceTimersByTime(5000);
    h.r.input('refactorbilling!', 16);
    vi.advanceTimersByTime(5000);
    expect(h.calls).toHaveLength(0);
    h.set({ busy: true });
    h.r.input(DRAFT, DRAFT.length, true);
    h.r.input(DRAFT, DRAFT.length);
    vi.advanceTimersByTime(5000);
    expect(h.calls).toHaveLength(0);
    const none = harness({ answering: () => null });
    none.r.input(DRAFT, DRAFT.length, true);
    expect(none.calls).toHaveLength(0);
    const off = harness();
    off.set({ on: false });
    off.r.input(DRAFT, DRAFT.length, true);
    expect(off.calls).toHaveLength(0);
  });

  it('sends the draft, the caret, the context and what was decided before', async () => {
    const h = harness();
    h.r.input(DRAFT, 5, true);
    expect(h.calls[0]?.req).toEqual({ sessionId: 's1', draftId: 'draft-1', rev: 1, draft: DRAFT, cursor: 5, prior: [], answering: { provider: 'p', model: 'm' }, governed: true });
    h.calls[0]?.resolve(answer(h.calls[0].req, [mark('billing helpers'), mark('ship it')]));
    await flush();
    h.r.choose('m-ship it', 'b');
    h.r.drop('m-billing helpers');
    h.r.input(DRAFT + ' today', DRAFT.length + 6, true);
    expect(h.calls[1]?.req.prior).toEqual([
      { id: 'm-ship it', text: 'ship it', kind: 'ambiguous', value: 'b', source: 'user' },
      { id: 'm-billing helpers', text: 'billing helpers', kind: 'ambiguous', dropped: true }
    ]);
  });
});

describe('feedforward: revisions, one read in flight (section 4, test 12)', () => {
  it('keeps one read in flight; the one waiting carries the latest text', async () => {
    const h = harness();
    h.r.input(DRAFT, DRAFT.length, true);
    h.r.input(DRAFT + ' a', DRAFT.length + 2, true);
    h.r.input(DRAFT + ' and b', DRAFT.length + 6, true);
    expect(h.calls).toHaveLength(1);
    h.calls[0]?.resolve(answer(h.calls[0].req, []));
    await flush();
    expect(h.calls.map((c) => [c.req.rev, c.req.draft])).toEqual([[1, DRAFT], [2, DRAFT + ' and b']]);
  });

  it('never lets an older answer replace a newer one, and drops a stale or skipped one', async () => {
    const h = harness();
    h.r.input(DRAFT, DRAFT.length, true);
    const first = h.calls[0]!;
    first.resolve(answer(first.req, [mark('ship it')], { rev: 1 }));
    await flush();
    expect(h.r.marks().map((m) => m.text)).toEqual(['ship it']);
    h.r.input(DRAFT + ' now', DRAFT.length + 4, true);
    const second = h.calls[1]!;
    second.resolve(answer(second.req, [], { stale: true }));
    await flush();
    expect(h.r.marks().map((m) => m.text)).toEqual(['ship it']);
    h.r.input(DRAFT + ' now!', DRAFT.length + 5, true);
    const third = h.calls[2]!;
    third.resolve(answer(third.req, [mark('billing helpers')], { skipped: 'timeout' }));
    await flush();
    expect(h.r.marks().map((m) => m.text)).toEqual(['ship it']);
  });

  it('drops an answer for a draft that was sent or switched away', async () => {
    const h = harness();
    h.r.input(DRAFT, DRAFT.length, true);
    h.r.forget();
    h.r.input(DRAFT, DRAFT.length, true);
    h.calls[0]?.resolve(answer(h.calls[0].req, [mark('ship it')]));
    await flush();
    expect(h.r.marks()).toEqual([]);
    expect(h.calls.map((c) => c.req.draftId)).toEqual(['draft-1', 'draft-2']);
  });

  it('fails quiet: a rejected read draws nothing and the next one still goes', async () => {
    const h = harness();
    h.r.input(DRAFT, DRAFT.length, true);
    h.calls[0]?.reject(new Error('the model is down'));
    await flush();
    expect(h.r.marks()).toEqual([]);
    expect(h.r.row()).toEqual({ assumed: [], chosen: [], quiet: [], answered: [] });
    h.r.input(DRAFT + ' x', DRAFT.length + 2, true);
    expect(h.calls).toHaveLength(2);
  });
});

describe('feedforward: re-anchoring (section 5, test 14)', () => {
  it('a mark moves with typing before it, and an edit inside it drops it until the next read', async () => {
    const h = harness();
    h.r.input(DRAFT, DRAFT.length, true);
    h.calls[0]?.resolve(answer(h.calls[0].req, [mark('billing helpers'), mark('ship it')]));
    await flush();
    const before = h.r.marks().map((m) => m.at);
    h.r.input('please ' + DRAFT, 7);
    expect(h.r.marks().map((m) => m.at)).toEqual(before.map((x) => x + 7));
    h.r.input('please refactor the billing helper and ship it', 34);
    expect(h.r.marks().map((m) => m.text)).toEqual(['ship it']);
  });

  it('an answer for an older text lands where its words are now', async () => {
    const h = harness();
    h.r.input(DRAFT, DRAFT.length, true);
    h.r.input('now ' + DRAFT, 0);
    h.calls[0]?.resolve(answer(h.calls[0].req, [mark('ship it')]));
    await flush();
    expect(h.r.marks().map((m) => m.at)).toEqual([('now ' + DRAFT).indexOf('ship it')]);
  });

  it('two equal words keep the one that was marked', () => {
    const t = 'run the tests, then run the tests again';
    const second = t.lastIndexOf('the tests');
    expect(reanchor({ at: second, text: 'the tests' }, t, 'x' + t)).toBe(second + 1);
    expect(reanchor({ at: t.indexOf('the tests'), text: 'the tests' }, t, t + ' now')).toBe(t.indexOf('the tests'));
    const first = t.indexOf('the tests');
    expect(reanchor({ at: first, text: 'the tests' }, t, t.replace('the tests', 'the test'))).toBeNull();
    const far = 'x'.repeat(10 * TIMING.nearby);
    expect([reanchor({ at: 0, text: 'ship' }, 'xship', 'xship'), reanchor({ at: 0, text: 'ship' }, far + 'ship', far + 'ship')]).toEqual([1, null]);
    expect(editOf('abcdef', 'abXdef')).toEqual({ from: 2, oldEnd: 3, nowEnd: 3 });
  });
});

describe('feedforward: choosing, the row, and what travels (sections 7.1, 9)', () => {
  async function read() {
    const h = harness();
    h.r.input(DRAFT, DRAFT.length, true);
    h.calls[0]?.resolve(answer(h.calls[0].req, [mark('billing helpers'), mark('ship it', { free: true })], { assumptions: [{ id: 'x1', text: 'the tests run first' }] }));
    await flush();
    return h;
  }

  it('a guess is dashed and assumed; a pick or a typed answer turns it solid', async () => {
    const h = await read();
    expect(h.r.marks().map((m) => m.chosen)).toEqual([false, false]);
    expect(h.r.row()).toMatchObject({ assumed: ['first billing helpers', 'first ship it', 'the tests run first'], chosen: [] });
    h.r.choose('m-billing helpers', 'b');
    h.r.choose('m-ship it', 'open a pull request', true);
    expect(h.r.marks().map((m) => m.chosen)).toEqual([true, true]);
    expect(h.r.row()).toMatchObject({ assumed: ['the tests run first'], chosen: ['second billing helpers', 'open a pull request'] });
    expect(h.r.at(DRAFT.indexOf('ship it'))).toMatchObject({ value: 'open a pull request', chosen: true, free: true });
    expect(h.r.row().quiet, 'the quiet row: what is assumed without asking, here the read\'s own assumption').toEqual(['the tests run first']);
  });

  it('everything the row shows travels, the picks marked as the person\'s; "only what I picked" sends those alone', async () => {
    const h = await read();
    h.r.choose('m-ship it', 'b');
    expect(h.r.commit('row')).toEqual({
      draftId: 'draft-1',
      readings: [
        { id: 'm-billing helpers', text: 'billing helpers', kind: 'ambiguous', reading: 'Read as', value: 'a', label: 'first billing helpers', source: 'model' },
        { id: 'm-ship it', text: 'ship it', kind: 'ambiguous', reading: 'Read as', value: 'b', label: 'second ship it', source: 'user' }
      ],
      assumptions: [{ id: 'x1', text: 'the tests run first' }]
    });
    expect(h.r.commit('picked')?.readings.map((x) => x.source)).toEqual(['user']);
    expect(h.r.commit('picked')?.assumptions).toEqual([]);
  });

  it('"Leave it as words" drops the mark and it is never drawn again for this draft', async () => {
    const h = await read();
    h.r.drop('m-ship it');
    expect(h.r.marks().map((m) => m.text)).toEqual(['billing helpers']);
    h.r.input(DRAFT + ' ok', DRAFT.length + 3, true);
    h.calls[1]?.resolve(answer(h.calls[1].req, [mark('billing helpers'), mark('ship it')]));
    await flush();
    expect(h.r.marks().map((m) => m.text)).toEqual(['billing helpers']);
  });

  it('a decided reading stays while its words do, even when the next answer leaves it out', async () => {
    const h = await read();
    h.r.choose('m-ship it', 'b');
    h.r.input(DRAFT + ' ok', DRAFT.length + 3, true);
    h.calls[1]?.resolve(answer(h.calls[1].req, []));
    await flush();
    expect(h.r.marks().map((m) => [m.text, m.chosen])).toEqual([['ship it', true]]);
  });

  it('nothing travels when nothing was read, and off clears the marks at once', async () => {
    expect(harness().r.commit()).toBeNull();
    const h = await read();
    h.set({ on: false });
    h.r.refresh();
    expect(h.r.marks()).toEqual([]);
    h.set({ on: true });
    expect(h.r.marks()).toEqual([]);
    h.set({ on: false });
    expect(h.r.commit()).toBeNull();
  });

  it('the cost assumption: governed starts on the model, ungoverned pins it', () => {
    expect(costAssume({ governed: true, smart: true, model: 'haiku 4.5' })).toMatch(/^>governed starts on /);
    expect(costAssume({ governed: false, smart: false, model: 'opus 5.5' })).toMatch(/^>ungoverned, pinned to /);
  });
});

describe('feedforward: where drafts are read (section 12, test 17a)', () => {
  const P: FeedforwardPrefs = { on: true, contexts: { sessions: true, bots: false, rooms: true }, bots: { atlas: 'on' }, rooms: { r1: 'off' }, subscriptions: true, travels: 'row' };
  it('the global switch beats everything; an override beats its context', () => {
    expect(readsHere('sessions', undefined, P)).toBe(true);
    expect(readsHere('bots', 'other', P)).toBe(false);
    expect(readsHere('bots', 'atlas', P)).toBe(true);
    expect(readsHere('rooms', 'r1', P)).toBe(false);
    expect(readsHere('rooms', 'r2', P)).toBe(true);
    expect(readsHere('bots', 'atlas', { ...P, on: false })).toBe(false);
  });
});

describe('feedforward: the mock\'s catalogue answers the same request (the lab and the page build)', () => {
  it('marks its words and leaves out what was dropped', async () => {
    vi.useRealTimers();
    const src = catalogSource(() => DECISIONS);
    const req: ReadRequest = { sessionId: null, draftId: 'd', rev: 1, draft: 'refactor src/billing and run the tests', cursor: 0, prior: [], answering: { provider: 'p', model: 'm' }, governed: true };
    const first = await src.read(req);
    expect(first.marks.length).toBeGreaterThan(0);
    for (const m of first.marks) expect(req.draft.startsWith(m.text, m.at)).toBe(true);
    const gone = first.marks[0]!;
    const again = await src.read({ ...req, rev: 2, prior: [{ id: gone.id, text: gone.text, kind: gone.kind, dropped: true }] });
    expect(again.marks.map((m) => m.id)).not.toContain(gone.id);
  });
});
