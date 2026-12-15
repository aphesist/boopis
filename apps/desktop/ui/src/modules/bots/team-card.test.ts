// @vitest-environment jsdom
/* A team plan's card as the host tells its build (ADR-0069): its bots in their own looks and the ones it keeps, each action where the
   apply is, the report as the host gave it, a failed build tried again and followed to the plan that tries it, in place. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { Bot, PlanProgress, PlanSuccessor, TeamPlan, TeamPlansSource } from '../../data';
import { buildPhrase, followed, latestOf, noteProgress, noteSuccessor, NOTHING_LEFT, planBody, RETRY_LABEL, rootOf } from './team-card';
import { mountHeld, planCard, wirePlan } from './held';

beforeAll(() => { setProvider(createMockProvider()); });
beforeEach(() => { document.body.replaceChildren(); });
const KAI = { id: 'kai', name: 'kai', shape: 'circle', color: '#3ecfa6', state: 'idle' } as unknown as Bot;
let n = 0;
const plan = (o: Partial<TeamPlan> = {}): TeamPlan => ({
  hash: 'p' + String(++n), title: 'a small crew', reason: 'You asked for help.', problems: [], notes: [], state: 'proposed', permanent: false, undoes: null, words: null, report: null, bot: 'kai', createdAt: '', expiresAt: null,
  actions: [
    { id: 'a0', mark: '+', target: 'bot pixel', name: 'pixel', what: 'draws', kind: 'create_bot', look: { shape: 'star', color: '#f2a65a' } },
    { id: 'a1', mark: '+', target: 'bot sage', name: 'sage', what: 'reads', kind: 'create_bot', look: { shape: 'drop', color: '#7c8cff' } },
    { id: 'a2', mark: '+', target: 'room crew', what: 'pixel and sage', kind: 'create_room' }
  ], kept: [{ name: 'kai' }], ...o
});
const orbOf = (row: Element | undefined): Element | null | undefined => row?.querySelector('orb-avatar');
const rowsOf = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-kit-part~="PlanRow"]')];

describe('the rows', () => {
  it('each planned bot leads with its own look; the bots it keeps are "already there", with no mark', () => {
    const box = document.createElement('div'); box.innerHTML = planBody(plan(), [KAI]).fields;
    const rows = rowsOf(box);
    expect(rows.map((r) => r.querySelector('.k7-plan__target')?.textContent)).toEqual(['pixel', 'sage', 'room crew', 'kai']);
    expect([orbOf(rows[0])?.getAttribute('shape'), orbOf(rows[0])?.getAttribute('color')]).toEqual(['star', '#f2a65a']);
    expect(orbOf(rows[2])).toBeNull();
    expect([rows[3]?.dataset['mark'], rows[3]?.textContent]).toEqual(['kept', 'keeps kai already there']);
    expect(rows.some((r) => r.dataset['state'])).toBe(false);   /* nothing is said of an apply before one began */
  });
  it('follows the host\'s steps: made with its time, making live at work, waiting; the count at the head', () => {
    const p = plan({ state: 'applying' });
    const step = (id: string, state: PlanProgress['state']): void => { noteProgress({ hash: p.hash, id, index: 0, target: id, state }); };
    step('a0', 'made'); step('a1', 'making'); step('a2', 'pending');
    const b = planBody({ ...p, result: { summary: '', made: 1, failed: 0, skipped: 0, warnings: [], done: [{ id: 'a0', kind: 'create_bot', state: 'made', target: 'pixel', tookMs: 12400 }] } }, [KAI]);
    const box = document.createElement('div'); box.innerHTML = b.fields;
    const rows = rowsOf(box);
    expect(rows.map((r) => r.dataset['state'] ?? '')).toEqual(['made', 'making', 'pending', '']);
    expect(rows[0]?.querySelector('.k7-plan__time')?.textContent).toBe('0:12');
    expect(orbOf(rows[1])?.hasAttribute('static')).toBe(false);
    expect(orbOf(rows[1])?.getAttribute('reaction')).toBe('work-dot');
    expect(b.countdown).toBe('1 of 3 made');
  });
  it('a failed build: the summary as the host said it, the counts, its warnings, each reason in one sentence, and Try again', () => {
    const p = plan({ state: 'failed', report: 'sage could not be made', actions: plan().actions.map((a) => ({ ...a, state: a.id === 'a0' ? 'made' : a.id === 'a1' ? 'failed' : 'skipped', ...(a.id === 'a1' ? { reason: 'Its folder is taken. Choose another name.' } : a.id === 'a2' ? { reason: 'It needed sage.' } : {}) })),
      result: { summary: 'Made pixel. sage could not be made.', made: 1, failed: 1, skipped: 1, warnings: ['pixel has no model yet.'], done: [] } });
    const b = planBody(p, [], { canRetry: true });
    expect([b.sub, b.countdown, b.word, b.retry]).toEqual(['Made pixel. sage could not be made.', '1 made · 1 failed · 1 skipped', { text: 'failed', tone: 'red' }, true]);
    const box = document.createElement('div'); box.innerHTML = b.fields;
    expect(rowsOf(box)[1]?.querySelector('.k7-plan__what')?.textContent).toBe('Its folder is taken.');
    expect(box.querySelector('.k7-plan__note')?.textContent).toBe('pixel has no model yet.');
    expect(planBody(p, [], { canRetry: false }).retry).toBe(false);
  });
  it('nothing left: no Try again, and it says everything is there now', () => {
    const b = planBody(plan({ state: 'failed', nothingLeft: true }), [], { canRetry: true });
    expect([b.retry, b.sub, b.word?.text]).toEqual([false, NOTHING_LEFT, 'nothing left']);
  });
  it('a plan tried again is drawn as the plan that tries it, keyed by the first of the chain', () => {
    const a = plan({ state: 'failed' }), b = plan({ state: 'applying', retryOf: a.hash });
    expect(followed([a, b]).map((x) => x.hash)).toEqual([a.hash, b.hash]);   /* the successor is not known yet */
    noteSuccessor(a.hash, b.hash);
    expect(followed([a, b]).map((x) => x.hash)).toEqual([b.hash]);
    expect([rootOf(b, [a, b]), latestOf(a.hash, [a, b])]).toEqual([a.hash, b.hash]);
  });
});

describe('in a bot\'s thread', () => {
  it('a failed plan holds to try again; the hold calls the retry', () => {
    const acts = { apply: vi.fn(), reject: vi.fn(), undo: vi.fn(), later: vi.fn(), change: vi.fn(), retry: vi.fn() };
    const c = document.body.appendChild(wirePlan(planCard(plan({ state: 'failed', report: 'sage could not be made' }), KAI, [], {}, { canRetry: true }), acts));
    expect([...c.querySelectorAll('.k7-ask__answers .k7-chip')].map((x) => x.textContent?.trim())).toEqual([RETRY_LABEL]);
    c.dispatchEvent(new CustomEvent('ui:commit'));
    expect([acts.retry.mock.calls.length, acts.apply.mock.calls.length]).toEqual([1, 0]);
  });
  it('applied: the host\'s summary is the receipt', () => {
    const c = planCard(plan({ state: 'applied', result: { summary: 'Made pixel and sage.', made: 2, failed: 0, skipped: 0, warnings: [], done: [] } }), KAI, []);
    expect(c.textContent).toContain('Made pixel and sage.');
  });
  it('the card follows the build in place, and a retry is the same card with the same orbs', async () => {
    let list: TeamPlan[] = [plan({ state: 'applying' })];
    const first = list[0] as TeamPlan;
    let progress: (e: PlanProgress) => void = () => undefined, succ: (e: PlanSuccessor) => void = () => undefined, changed: () => void = () => undefined;
    const src: TeamPlansSource = {
      list: () => Promise.resolve(list), apply: () => Promise.resolve(first), reject: () => Promise.resolve(first), undo: () => Promise.resolve(first),
      subscribe: (fn) => { changed = fn; return () => undefined; }, progress: (fn) => { progress = fn; return () => undefined; }, successors: (fn) => { succ = fn; return () => undefined; },
      retry: () => { const next = plan({ state: 'applying', retryOf: first.hash }); list = [next, { ...first, successor: next.hash }]; succ({ hash: next.hash, retryOf: first.hash }); return Promise.resolve(next); }
    };
    (data() as { teamPlans?: TeamPlansSource }).teamPlans = src;
    const box = document.body.appendChild(document.createElement('div'));
    const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
    mountHeld(box, KAI, () => [KAI], () => undefined); await flush();
    const card = box.firstElementChild as HTMLElement, pixel = orbOf(rowsOf(card)[0]);
    progress({ hash: first.hash, id: 'a0', index: 0, target: 'pixel', state: 'making' });
    expect(box.firstElementChild).toBe(card);
    expect(rowsOf(card)[0]?.dataset['state']).toBe('making');
    expect(orbOf(rowsOf(card)[0])).toBe(pixel);
    list = [{ ...first, state: 'failed', result: { summary: 'pixel could not be made.', made: 0, failed: 1, skipped: 2, warnings: [], done: [] } }];
    changed(); await flush();
    expect([box.firstElementChild === card, card.dataset['planState'], card.textContent?.includes(RETRY_LABEL)]).toEqual([true, 'failed', true]);
    card.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true })); await flush(); await flush();
    expect(box.children.length).toBe(1);
    expect(box.firstElementChild).toBe(card);
    expect(card.dataset['planHash']).not.toBe(first.hash);
    expect(orbOf(rowsOf(card)[0])).toBe(pixel);
    delete (data() as { teamPlans?: TeamPlansSource }).teamPlans;
  });
});

describe('the build, said under the card', () => {
  it('names what is being made from the host\'s steps; before and after any, it says the build is starting or finishing', () => {
    const p = plan({ state: 'applying' });
    expect(buildPhrase(p)).toBe('Starting the build');
    noteProgress({ hash: p.hash, id: 'a0', index: 0, target: 'a0', state: 'making' });
    expect(buildPhrase(p)).toBe('Making pixel');
    noteProgress({ hash: p.hash, id: 'a0', index: 0, target: 'a0', state: 'made' });
    noteProgress({ hash: p.hash, id: 'a2', index: 2, target: 'a2', state: 'making' });
    expect(buildPhrase(p)).toBe('Adding room crew');
    noteProgress({ hash: p.hash, id: 'a2', index: 2, target: 'a2', state: 'made' });
    expect(buildPhrase(p)).toBe('Finishing the build');
    const q = plan({ hash: p.hash + '-f', state: 'applying' });
    noteProgress({ hash: q.hash, id: 'a0', index: 0, target: 'a0', state: 'failed' });
    expect(buildPhrase(q), 'a step that failed is past too: the build is not starting again').toBe('Finishing the build');
  });
});
