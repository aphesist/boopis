// @vitest-environment jsdom
/* A bot a build is still making is held back from the sidebar; the moment the source says it is finished its row is there (15 December,
   the real app: a bot built without a failure never appeared, because the finished bot's event left the old mark on the tab's copy). */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Bot } from '../../data';
import { S } from './model';
import { makeRow } from './list';
import { onBotsEvent } from './room';

const kai = (more: Partial<Bot> = {}): Bot => ({
  id: 'kai', name: 'kai', role: 'writes and reviews code', shape: 'drop', color: '#4fc9a8', state: 'idle', attention: null, paused: false, activity: '', spent: '', last: null, ideas: [],
  cfg: { instructions: '', gov: 'ungoverned', model: 'main/fake-a', cap: '', cron: '', channels: { app: true }, approvals: {}, workspace: 'worktree' }, ...more
} as Bot);

describe('a bot a build is making, in the Bots tab', () => {
  beforeEach(() => { S.bots = []; S.rows.clear(); document.body.replaceChildren(); });
  it('is held back while it is half-made and is in the sidebar the moment it is finished', () => {
    S.bots = [kai()];
    const row = makeRow(S.bots[0] as Bot); document.body.append(row);
    onBotsEvent({ type: 'bot', bot: kai({ unfinished: true }) }, { announce: () => undefined });
    expect([S.bots[0]?.unfinished, row.hidden], 'half-made: not a working bot yet').toEqual([true, true]);
    onBotsEvent({ type: 'bot', bot: kai() }, { announce: () => undefined });   /* finished: the event carries no mark */
    expect([S.bots[0]?.unfinished, row.hidden], 'finished: the mark is gone and the row shows').toEqual([undefined, false]);
  });
});
