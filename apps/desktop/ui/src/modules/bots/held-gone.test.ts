// @vitest-environment jsdom
/* The held strip after the first run's way out (the owner's pass: "Remove 1 bot · kai archive" waited there, kai long gone): a plan whose every
   action takes away a bot that is not there, and the way back of a plan the first run answered, are never offered; any other still is. */
import { describe, expect, it } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { Bot, DataProvider, TeamPlan } from '../../data';
import { FIRST_RUN_PLAN } from '../../lab/board-fixtures';
import { S } from '../onboarding/chat-state';
import { mountHeld } from './held';

const BOOPIS = { id: 'boopis', name: 'boopis', shape: 'circle', color: '#ffffff', state: 'idle' } as unknown as Bot;
const plan = (hash: string, o: Partial<TeamPlan>): TeamPlan => ({ ...FIRST_RUN_PLAN, hash, bot: 'boopis', state: 'proposed', ...o } as TeamPlan);
describe('the held strip never offers what cannot be done', () => {
  it('a removal of a bot that is gone, and the undo of a plan the first run answered, are left out; a live proposal stays', async () => {
    S.past = [{ step: 'built', you: 'Hold to build this team', lines: [], ask: 'kai could not be made.', receipt: 'Just you and me', plan: true, hash: 'p-first' }];
    const plans = [plan('p-gone', { actions: [{ mark: '-', target: 'bot kai', what: 'archive (it can be restored)' }], undoes: null }), plan('p-undo', { undoes: 'p-first' }), plan('p-live', { undoes: null })];
    const base = createMockProvider();
    setProvider({ ...base, teamPlans: { list: () => Promise.resolve(plans), apply: () => Promise.reject(new Error('no')), reject: () => Promise.reject(new Error('no')), undo: () => Promise.reject(new Error('no')), subscribe: () => () => undefined } } as DataProvider);
    const box = document.createElement('div'); document.body.replaceChildren(box);
    mountHeld(box, BOOPIS, () => [BOOPIS], () => undefined);
    await new Promise((r) => setTimeout(r, 80));
    expect([...box.querySelectorAll('[data-plan-hash]')].map((c) => c.getAttribute('data-plan-hash'))).toEqual(['p-live']);
    S.past = [];
  });
});
