import { describe, expect, it } from 'vitest';
import type { AgentTurn } from '../../data/types';
import { transcriptToTurns } from '../map';
import { threadFrom } from './bot-history';
import { typedText } from './stored-rows';

const ENGINE: ReadonlyArray<readonly [what: string, row: { text: string; display_kind?: string }]> = [
  ['a worker that finished, named by its kind', { text: 'calc.add adds', display_kind: 'async_delegation_complete' }],
  ['a process that finished', { text: '[IMPORTANT: Background process p1 completed.]', display_kind: 'process_complete' }],
  ['a turn picked up again after a restart', { text: '[System note: Your previous turn was interrupted mid-run', display_kind: 'auto_continue' }],
  ['a persona change', { text: '[System: The persona changed.]', display_kind: 'personality_switch' }],
  ['an internal notification', { text: 'wake up', display_kind: 'internal_notification' }],
  ['a kind this app does not know', { text: 'something', display_kind: 'new_kind' }],
  ['its own mid-turn wrapper under another mark', { text: '[OUT-OF-BAND USER MESSAGE — x]\nrun it\n[/OUT-OF-BAND USER MESSAGE]', display_kind: 'internal_notification' }]
];

describe('a stored user row the person did not write', () => {
  for (const [what, row] of ENGINE) {
    it('is never shown as theirs: ' + what, () => {
      const rows = [{ role: 'user', text: 'fix add' }, { role: 'assistant', text: 'Handed over.' }, { role: 'user', ...row }, { role: 'assistant', text: 'It is done.' }] as never;
      const turns = transcriptToTurns(rows, 's:');
      expect(turns.map((t) => t.role)).toEqual(['user', 'assistant', 'assistant']);
      expect((turns[2] as AgentTurn).paragraphs).toEqual(['It is done.']);
      expect(JSON.stringify(threadFrom(rows, 'nina', 'h:'))).not.toContain(row.text);
    });
  }
});

describe('a row the plugin held back', () => {
  const held = '[Message withheld: a pre_llm_call policy hook blocked it.]';
  it('reads as what the person typed, with the refusal under it', () => {
    const turns = transcriptToTurns([{ role: 'user', text: held, display_metadata: { withheld_prompt: 'fix add' } }, { role: 'assistant', text: 'Not here.' }, { role: 'user', text: 'go on' }, { role: 'assistant', text: 'Done.' }] as never, 's:');
    expect(turns).toMatchObject([{ role: 'user', text: 'fix add' }, { refused: 'Not here.' }, { text: 'go on' }, { status: 'done', paragraphs: ['Done.'] }]);
    expect(turns[3]).not.toHaveProperty('refused');
  });
  it('is neither theirs nor a refusal of theirs when it was the engine\'s own note: a worker that ended while a stronger one took over', () => {
    {
      const turns = transcriptToTurns([{ role: 'user', text: 'fix add' }, { role: 'assistant', text: 'Handed over.' }, { role: 'user', text: held, display_kind: 'async_delegation_complete', display_metadata: { withheld_prompt: '[ASYNC DELEGATION COMPLETE] x' } }, { role: 'assistant', text: 'This is still being worked on.' }, { role: 'user', text: 'and?' }] as never, 's:');
      expect(turns).toMatchObject([{ text: 'fix add' }, { paragraphs: ['Handed over.'] }, { text: 'and?' }]);
      expect(turns).toHaveLength(3);
    }
  });
});

describe('what the person did write', () => {
  const pasted = ['[System note: x] why?', '[System: x', '[SYSTEM] x', '[Runtime note: x', '[CONTEXT SUMMARY]: x', '[PRIOR CONTEXT x', '[Model switched to x', '[ASYNC DELEGATION COMPLETE] x', '[IMPORTANT: Background process x', 'A background subagent you dispatched earlier has finished.', '[boopis] x', '[boopis cascade] x', '[OUT-OF-BAND USER MESSAGE x]\nhi\n[/OUT-OF-BAND USER MESSAGE]'];
  it('is never left out on a guess: a pasted log line is shown as it was typed, in a session and in a bot\'s chat', () => {
    for (const text of pasted) {
      const rows = [{ role: 'user', text, display_metadata: { submission_id: 'sub-1' } }, { role: 'assistant', text: 'Read.' }] as never;
      expect(transcriptToTurns(rows, 's:')[0]).toMatchObject({ role: 'user', text });
      expect(threadFrom(rows, 'nina', 'h:')[0]).toMatchObject({ who: 'you', text });
    }
  });
  it('stays, with the words they typed', () => {
    expect(typedText({ role: 'user', text: 'IMPORTANT: keep the API' })).toBe('IMPORTANT: keep the API');
    expect(typedText({ role: 'user', text: '[IMPORTANT: read this first] go' })).toBe('[IMPORTANT: read this first] go');
    expect(typedText({ role: 'user', text: '/work fix it', display_kind: 'skill_invocation' })).toBe('/work fix it');
    expect(typedText({ role: 'user', text: 'no', display_kind: 'content_refused' })).toBe('no');
    expect(typedText({ role: 'user', text: '[OUT-OF-BAND USER MESSAGE — a direct message from the user]\nuse tabs\n[/OUT-OF-BAND USER MESSAGE]', display_kind: 'steer' })).toBe('use tabs');
  });
});
