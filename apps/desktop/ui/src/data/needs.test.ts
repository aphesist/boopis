/* A session's Needs you from its waits (data/needs.ts), one case per kind, both directions: what blocks the turn is 'approval' and the
   sidebar puts it under Needs you even while the session runs (sections.ts); the rest is 'question' and stays under Working while it runs. */
import { describe, expect, it } from 'vitest';
import { needsFrom } from './needs';
import { createMockProvider } from './mock-provider';
import type { FormSpec, SessionSummary, Wait } from './types';
import { sectionOf } from '../modules/session/sections';

const form = (data: Partial<FormSpec>): Wait => ({ id: 'w', kind: 'form', who: 'agent', title: 't', data: { id: 'f', title: 't', schema: {}, kind: 'question', ...data } as FormSpec });
const KINDS: Array<[string, Wait, 'approval' | 'question']> = [
  ['the gateway\'s approval', { id: 'a', kind: 'approval', bot: 'kai', who: 'kai', title: 't', data: { from: 'kai', title: 't', quote: '', item: [], meta: '' } }, 'approval'],
  ['a hold-to-approve AskCard', form({ kind: 'approval', schema: {} }), 'approval'],
  ['a permission\'s "Hold to allow once" tool row', form({ kind: 'permission', schema: { properties: { choice: { type: 'string', enum: ['once', 'session', 'deny'] } } } }), 'approval'],
  ['an open blank', { id: 'b', kind: 'blank', who: 'agent', title: 't', data: { question: 'q', options: [] } } as unknown as Wait, 'question'],
  ['a mod\'s $.ui.ask', form({ kind: 'choice', origin: { kind: 'mod', plugin: 'test-runner' }, schema: { properties: { answer: { type: 'string', enum: ['a', 'b'] } } } }), 'question'],
  ['a clarify', form({ kind: 'question', schema: { properties: { answer: { type: 'string' } } } }), 'question'],
  ['a credential card', form({ kind: 'credential', schema: { properties: { value: { type: 'string' } } } }), 'question']
];
const row = (needs: 'approval' | 'question' | null, running: boolean): SessionSummary => ({ id: 's', project: 'p', title: 't', when: 'now', running, ...(needs ? { needs } : {}) });

describe('a session\'s Needs you, per kind', () => {
  for (const [name, w, want] of KINDS) {
    it(`${name} is '${want}': ${want === 'approval' ? 'under Needs you while the turn runs' : 'under Working while the turn runs, Needs you once it stops'}`, () => {
      const needs = needsFrom([w]);
      expect(needs).toBe(want);
      expect(sectionOf(row(needs, true))).toBe(want === 'approval' ? 'needs' : 'working');
      expect(sectionOf(row(needs, false))).toBe('needs');
    });
  }
  it('an approval wins over a question, and nothing waiting is nothing', () => {
    expect(needsFrom([KINDS[3]![1], KINDS[1]![1]])).toBe('approval');
    expect(needsFrom([])).toBeNull();
  });
});

describe('the mock\'s rows', () => {
  it('carry the flag from the same function: the open blank in s1, gone once answered', () => {
    const p = createMockProvider({ simulate: false });
    expect(p.sessions.list.get().find((s) => s.id === 's1')?.needs).toBe('question');
    p.sessions.answerBlank?.('s1', 'yes');
    expect(p.sessions.list.get().find((s) => s.id === 's1')?.needs).toBeUndefined();
  });
});
