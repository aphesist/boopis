// @vitest-environment jsdom
/* Each waiting part F8 visits has its own key, unique in its stop (core/dom.ts `waitKey`): a bot's approval (room, group room), a held plan,
   a parked step (session kinds: session/f8-forms.test.ts); a dev build refuses none or a key twice (`keyedParts`). */
import { describe, expect, it } from 'vitest';
import { keyedParts, waitingParts, waitKey } from '../../core/dom';
import { data, setProvider } from '../../data';
import type { ApprovalMessage, Bot, ParkedStep, TeamPlan } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import '../cards';
import { parkedCard, planCard } from './held';
import { approvalCard } from './room';

const PLAN: TeamPlan = { hash: 'a'.repeat(64), title: 'a small crew', reason: 'reviews', actions: [{ mark: '+', target: 'kai', what: 'reviews pull requests' }], problems: [], notes: [], state: 'proposed', permanent: false, undoes: null, words: null, report: null, bot: 'boopis', createdAt: '2026-11-27T09:45:00Z', expiresAt: null };
const STEP: ParkedStep = { id: 'p1', bot: 'kai', rule: 'Ask before a git force-push', tool: 'Run a command · git push', at: '2026-11-27T02:00:00Z', expiresAt: '2026-12-04T02:00:00Z', choices: ['once', 'always', 'deny'] };
const ASK = (id: string): ApprovalMessage => ({ kind: 'approval', id, who: 'nina', t: '11:20', data: { from: 'nina', title: 'Deploy ' + id, rule: 'Deploys need my OK', item: ['pnpm deploy'], quote: '', meta: '' } });
const keysOf = (v: HTMLElement): string[] => waitingParts(v, false).map(waitKey);

describe('the keys of what waits in a bot\'s thread', () => {
  it('two approvals, a team plan and a parked step: each its own key, none the element fallback, none twice; the dev check passes', () => {
    setProvider(createMockProvider({ simulate: false }));
    const b = data().bots.snapshot().bots.find((x) => x.id === 'nina') as Bot;
    const v = document.createElement('div'); document.body.replaceChildren(v);
    v.append(approvalCard(b, ASK('ap1')), approvalCard(b, ASK('ap2')), planCard(PLAN, b, [b]), parkedCard(STEP, b));
    const keys = keysOf(v);
    expect(keys).toEqual(['id:ask:ap1', 'id:ask:ap2', 'id:plan-' + PLAN.hash, 'id:parked-p1']);
    expect(() => keyedParts(waitingParts(v, false))).not.toThrow();
  });
  it('a group room shows the same card in its gutter: the same key, so deciding it anywhere is the same part', () => {
    setProvider(createMockProvider({ simulate: false }));
    const b = data().bots.snapshot().bots.find((x) => x.id === 'nina') as Bot;
    const v = document.createElement('div'); const slot = document.createElement('div'); slot.className = 'bt-ask k7-gutter';
    slot.append(approvalCard(b, ASK('ap1'))); v.append(slot); document.body.replaceChildren(v);
    expect(keysOf(v)).toEqual(['id:ask:ap1']);
  });
  it('the dev check fails loudly on a part with no key of its own, and on a key twice', () => {
    const v = document.createElement('div'); document.body.replaceChildren(v);
    v.innerHTML = '<div data-kit="AskCard" data-state="needs"><button data-hold>bare</button></div>';
    expect(() => keyedParts(waitingParts(v, false))).toThrow(/no key of its own/);
    v.innerHTML = '<div data-kit="AskCard" data-state="needs" data-key=""><button data-hold>empty</button></div>';
    expect(() => keyedParts(waitingParts(v, false))).toThrow(/no key of its own/);
    v.innerHTML = '<div data-kit="AskCard" data-state="needs" data-wait-key="a"><button data-hold>1</button></div><div data-kit="AskCard" data-state="needs" data-wait-key="a"><button data-hold>2</button></div>';
    expect(() => keyedParts(waitingParts(v, false))).toThrow(/the key id:a twice/);
  });
});
