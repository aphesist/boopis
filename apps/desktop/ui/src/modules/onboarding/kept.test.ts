// @vitest-environment jsdom
/* What the kept thread says outside its cards comes back true (the owner's pass: "Add Context7" offered again after a relaunch, though it was
   added): the store row's end state is kept and checked against what is installed; a receipt's Undo only while the host still offers it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { DataProvider, TeamPlan } from '../../data';
import { FIRST_RUN_PLAN, boardFirstRunBots } from '../../lab/board-fixtures';
import { botsAt, mountBotsPart } from './bots';
import { S, savePast, undoable } from './chat-state';
import { writeLedger } from './ledger';

const pause = (ms = 80): Promise<void> => new Promise((r) => setTimeout(r, ms));
let el: HTMLElement;
/* the chat's log, as room.ts gives it: each later exchange put at the thread's end, beside the first */
const mount = async (): Promise<void> => {
  el = document.createElement('div'); const box = document.createElement('div'); el.append(box); document.body.replaceChildren(el);
  mountBotsPart(box, { ask: () => undefined, redraw: () => undefined, place: (n) => { el.append(n); } }); await pause(150);
};
const relaunch = (): void => { Object.assign(S, { past: [], step: 'greet', plan: null, conn: { state: 'idle', why: '' } }); undoable.clear(); };
/** the first run over a host where the connector is `installed` (or the host cannot say) and the plans are `plans`: its bots are there
    once the plan is applied, and the add waits for them (`to`: the bots it went to) */
const to: string[][] = [];
const BROKEN = 'It needs npm and node.', TIMED = 'Wait a moment, then test this connector again.';
/* what the host says when the row asks again (`again`), and what it was asked; `hold` keeps the next answer back until it is let go */
let there: { broken?: string; signin?: boolean; unsure?: boolean } = { broken: BROKEN };
const asked: string[] = [], hold: { go: (() => void) | null } = { go: null };
/* `wait`: the plans are read only once it settles; `reads`: what the read-back of a broken row says (`unsure`: its test named no cause) */
const gate: { wait: Promise<void> | null; reads: { broken: string; unsure?: boolean } } = { wait: null, reads: { broken: BROKEN } };
function host(installed: boolean | null, plans: TeamPlan[], broken = false, bots?: string[]): void {
  const base = boardFirstRunBots(false)(createMockProvider()) as DataProvider & { onboarding: NonNullable<DataProvider['onboarding']>; teamPlans: NonNullable<DataProvider['teamPlans']> };
  const team = boardFirstRunBots(true)(createMockProvider()).bots.snapshot().bots, applied = (): boolean => plans.some((p) => p.state === 'applied');
  setProvider({ ...base, onboarding: { ...base.onboarding, propose: () => Promise.resolve(plans[0]?.hash ?? ''), ...(bots ? { connector: () => Promise.resolve({ id: 'github', name: 'GitHub', why: 'Let kai and moss read issues and pull requests', bots }) } : {}), addConnector: async (_id, steps) => { to.push([...await steps.ready()]); return { state: 'added', ...(broken ? { broken: BROKEN } : {}) }; },
    ...(installed === null ? {} : { installed: async (_id, _to, again) => {
      if (again) { asked.push(again); await new Promise<void>((r) => { hold.go = r; }); return there; }
      return installed ? (broken ? gate.reads : {}) : null;
    } }) },
    bots: { ...base.bots, snapshot: () => ({ bots: applied() ? team : base.bots.snapshot().bots, threads: {} }) },
    teamPlans: { ...base.teamPlans, list: () => (gate.wait ?? Promise.resolve()).then(() => plans), apply: () => { const p = { ...plans[0] as TeamPlan, state: 'applied' as const, result: { summary: 'Made kai.', made: 1, failed: 0, skipped: 0, warnings: [], done: [] } }; plans.splice(0, 1, p); return Promise.resolve(p); } } });
}
const rowSays = (): string => el.querySelector('[data-ob="connector"]')?.textContent ?? '';
const offered = (): boolean => !!el.querySelector('[data-ob="connector"] [data-ob-act="connector"]');
beforeEach(() => { gate.wait = null; gate.reads = { broken: BROKEN }; localStorage.clear(); writeLedger({ sessions: 'done', bots: 'todo' }); relaunch(); });

describe('scene: the kept thread\'s rows tell the truth when the chat opens', { timeout: 20000 }, () => {
  async function addedThenDone(installed: boolean | null, plans: TeamPlan[], broken = false): Promise<void> {
    host(installed, plans, broken);
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount();
    el.querySelector<HTMLElement>('[data-ob="connector"] [data-ob-act="connector"]')?.click(); await pause();
    expect(rowSays(), 'added before the build: it waits for the bots it is for').toContain('adds once kai and moss are made');
    el.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    await new Promise<void>((r) => { const t = setInterval(() => { if (el.querySelector('[data-ob="reach"]')) { clearInterval(t); r(); } }, 50); });
    await vi.waitFor(() => { expect(rowSays()).toContain(broken ? 'added, not connected' : 'added'); }, { timeout: 3000 });
    expect(to.pop(), 'given to the bots the row names, once made').toEqual(['kai', 'moss']);
    el.querySelector<HTMLElement>('[data-ob="reach"] [data-value="done"]')?.click(); await pause();
    if (installed !== null) await vi.waitFor(() => { expect(el.querySelector('[data-ob-act="undo"]'), 'Undo from the moment the part ends, in the same window').toBeTruthy(); });
  }
  it('added and still installed: "added" and nothing offered, opened again and relaunched; the receipt has Undo once the part is over', async () => {
    const plans: TeamPlan[] = [{ ...FIRST_RUN_PLAN, hash: 'p-kept-1' }];
    await addedThenDone(true, plans);
    for (const how of ['opened again', 'relaunched']) {
      if (how === 'relaunched') relaunch();
      await mount();
      expect([rowSays().includes('added'), offered()], how).toEqual([true, false]);
      expect(el.querySelector('[data-ob-act="undo"][data-plan="p-kept-1"]'), how + ': Undo, the host still offering it').toBeTruthy();
    }
    plans.push({ ...FIRST_RUN_PLAN, hash: 'p-kept-1-back', undoes: 'p-kept-1', state: 'proposed' });
    relaunch(); await mount();
    expect(el.querySelector('[data-ob-act="undo"]'), 'its way back already asked: no Undo').toBeNull();
  });
  it('added, then removed outside the chat: the offer comes back; a failed add is offered again', async () => {
    await addedThenDone(false, [{ ...FIRST_RUN_PLAN, hash: 'p-kept-2' }]);
    relaunch(); await mount();
    expect([rowSays().includes('added'), offered()]).toEqual([false, true]);
    S.conn = { state: 'failed', why: 'Could not add it: no.' }; relaunch(); localStorage.setItem('x', '1');
    await mount();
    expect(offered()).toBe(true);
  });
  it('added but not connecting: no green "added", the reason and what to do, opened again and relaunched; nothing offered twice', async () => {
    await addedThenDone(true, [{ ...FIRST_RUN_PLAN, hash: 'p-kept-4' }], true);
    for (const how of ['opened again', 'relaunched']) {
      if (how === 'relaunched') relaunch();
      await mount();
      expect([rowSays().includes('added, not connected'), rowSays().includes(BROKEN), offered(), !!el.querySelector('[data-ob="connector"] [data-tone="ok"]')], how).toEqual([true, true, false, false]);
    }
  });
  it('the row\'s control asks again: Test again (testing meanwhile) redraws it from the test; a test owing a sign-in offers Sign in', async () => {
    await addedThenDone(true, [{ ...FIRST_RUN_PLAN, hash: 'p-kept-6' }], true);
    const act = (a: string): void => { el.querySelector<HTMLElement>('[data-ob="connector"] [data-ob-act="' + a + '"]')?.click(); };
    const answer = async (says: typeof there, word: string): Promise<void> => {
      await vi.waitFor(() => { expect(rowSays()).toContain(word); }); there = says; hold.go?.(); await pause();
    };
    expect(rowSays()).not.toContain('Settings, Connectors, for');
    act('retest'); await answer({ broken: BROKEN }, 'testing');
    expect([rowSays().includes('added, not connected'), rowSays().includes(BROKEN), !!el.querySelector('[data-ob-act="retest"]')]).toEqual([true, true, true]);
    act('retest'); await answer({ broken: 'It did not connect.', unsure: true }, 'testing');
    expect([rowSays().includes(BROKEN), rowSays().includes('It did not connect.')], 'a test that named no cause keeps the one the row gives').toEqual([true, false]);
    act('retest'); await answer({ broken: TIMED }, 'testing');
    expect([rowSays().includes(TIMED), rowSays().includes(BROKEN)], 'one that names another cause says it').toEqual([true, false]);
    act('retest'); await answer({ signin: true }, 'testing');
    expect([rowSays().includes('added, sign-in later'), !!el.querySelector('[data-ob-act="signin"]'), !!el.querySelector('[data-ob-act="retest"]')]).toEqual([true, true, false]);
    act('signin'); await answer({}, 'signing in');
    expect([rowSays().includes('added'), !!el.querySelector('[data-ob="connector"] [data-tone="ok"]'), !!el.querySelector('[data-ob="connector"] [data-ob-act]'), asked]).toEqual([true, true, false, ['test', 'test', 'test', 'test', 'signin']]);
  });
  it('Undo is there when the part ends, though the chat was drawn again before the plans were read (build 16: 8 of 12 runs)', async () => {
    host(true, [{ ...FIRST_RUN_PLAN, hash: 'p-kept-7' }]);
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount();
    el.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    await vi.waitFor(() => { expect(el.querySelector('[data-ob="reach"]')).toBeTruthy(); }, { timeout: 3000 });
    let go = (): void => undefined; gate.wait = new Promise((r) => { go = r; });
    el.querySelector<HTMLElement>('[data-ob="reach"] [data-value="done"]')?.click();
    await mount();   /* the room draws the chat again at Done, while the part's end still reads the plans */
    go();
    await vi.waitFor(() => { expect(el.querySelector('[data-ob-act="undo"][data-plan="p-kept-7"]')).toBeTruthy(); }, { timeout: 2000 });
  });
  it('relaunched, the row shows its kept reason from the start; a read-back that names no cause never changes it, one that names it does', async () => {
    await addedThenDone(true, [{ ...FIRST_RUN_PLAN, hash: 'p-kept-8' }], true);
    relaunch(); gate.reads = { broken: 'It did not connect.', unsure: true };
    await mount();
    expect(rowSays()).toContain(BROKEN);
    await pause(200);
    expect([rowSays().includes(BROKEN), rowSays().includes('It did not connect.')]).toEqual([true, false]);
    S.conn = { state: 'broken', why: 'It did not connect.' }; savePast(); relaunch(); gate.reads = { broken: BROKEN };   /* build 17: kept generic */
    await mount(); await pause(200);
    expect([rowSays().includes(BROKEN), rowSays().includes('It did not connect.')], 'the cause comes back with the next read').toEqual([true, false]);
  });
  it('the host names the bots: the row goes to those, never to a guess from its line', async () => {
    host(true, [{ ...FIRST_RUN_PLAN, hash: 'p-kept-5' }], false, ['moss']);
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount();
    el.querySelector<HTMLElement>('[data-ob="connector"] [data-ob-act="connector"]')?.click(); await pause();
    expect(rowSays()).toContain('adds once moss is made');
    el.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    await vi.waitFor(() => { expect(to.pop()).toEqual(['moss']); }, { timeout: 3000 });
  });
  it('while the part runs the receipt offers no Undo: its way back could not be held here', async () => {
    const plans: TeamPlan[] = [{ ...FIRST_RUN_PLAN, hash: 'p-kept-3' }];
    host(true, plans);
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount();
    el.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    await new Promise<void>((r) => { const t = setInterval(() => { if (el.textContent?.includes('Built at')) { clearInterval(t); r(); } }, 50); });
    expect(el.querySelector('[data-ob-act="undo"]')).toBeNull();
  });
});
