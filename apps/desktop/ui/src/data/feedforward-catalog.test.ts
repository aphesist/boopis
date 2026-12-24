import { describe, expect, it } from 'vitest';
import { catalogSource } from './feedforward-catalog';
import type { ReadRequest } from './feedforward-types';
import type { DecisionKind } from './types';

const kind = (id: string, pattern: string, more: Partial<DecisionKind> = {}): DecisionKind => ({ id, title: id, pattern, options: [{ value: 'a', label: 'a', desc: '' }], guess: [], fallback: 'a', single: false, ...more } as DecisionKind);
const read = (kinds: DecisionKind[], draft: string, prior: ReadRequest['prior'] = []): Promise<string[]> =>
  catalogSource(() => kinds).read({ draftId: 'd', rev: 1, draft, cursor: 0, prior, sessionId: null, answering: null, governed: false } as unknown as ReadRequest).then((r) => r.marks.map((m) => m.text));

describe('the mock\'s reader', () => {
  it('marks words in the order they stand, none over another', async () => {
    expect(await read([kind('long', 'clean up'), kind('short', 'up|soon')], 'soon, clean up')).toEqual(['soon', 'clean up']);
  });
  it('a kind that reads one word a draft stops at its first', async () => {
    expect(await read([kind('one', 'soon', { single: true })], 'soon and soon')).toEqual(['soon']);
    expect(await read([kind('any', 'soon')], 'soon and soon')).toEqual(['soon', 'soon']);
  });
  it('never asks again about a reading the person dropped', async () => {
    const dropped = { id: 'any|soon', text: 'soon', kind: 'any', reading: 'any', value: '', dropped: true } as unknown as ReadRequest['prior'][number];
    expect(await read([kind('any', 'soon')], 'soon', [dropped])).toEqual([]);
  });
});
