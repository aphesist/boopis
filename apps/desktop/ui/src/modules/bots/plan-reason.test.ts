// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { planFrom } from '../../host/live/held';
import { planRows } from './team-card';

const plan = (action: Record<string, unknown>): ReturnType<typeof planFrom> => planFrom({ plan_hash: 'h'.repeat(64), title: 'Add 1 bot', reason: 'Code and reviews', state: 'failed', permanent: false, undoes: null, words: null,
  report: { summary: 'kai could not be made.', made: 0, failed: 1, skipped: 0, warnings: [], done: [] }, created_at: 't', expires_at: null, problems: [], notes: [], actions: [{ id: 'a0', mark: '+', target: 'bot kai', what: 'new', name: 'kai', ...action }] });
const reason = (action: Record<string, unknown>): string | undefined => { const p = plan(action); return p ? planRows(p, [])[0]?.reason : undefined; };

describe('a failed bot\'s row says why in a person\'s words', () => {
  it('the host\'s step ("Enabling boopis."), with no kind and no code: the catalog\'s sentence for a bot not set up', () => {
    expect(reason({ state: 'failed', reason: 'Enabling boopis.' })).toBe('boopis could not finish setting up that bot.');
    expect(reason({ state: 'failed', reason: 'Enabling boopis.', kind: 'create_bot' })).toBe('boopis could not finish setting up that bot.');
  });
  it('a code: that code\'s sentence, whatever the reason says', () => {
    expect(reason({ state: 'failed', reason: 'Enabling boopis.', code: 'hx.bots.engine_failed' })).not.toContain('Enabling');
    expect(reason({ state: 'failed', reason: 'Enabling boopis.', code: 'hx.bots.prepare_failed' })).toBe('boopis could not finish setting up that bot.');
  });
  it('a reason a person reads stays as the host said it', () => {
    expect(reason({ state: 'failed', reason: 'Its folder is taken.' })).toBe('Its folder is taken.');
  });
});
