import { describe, expect, it } from 'vitest';
import type { TranscriptMessage } from '../../vendor/hermes-shared/gateway-contract.generated';
import { threadFrom } from './bot-history';
import { isCut, stoppedWords } from './interrupted';

const CUT = 'Your request was not processed. Send it again if you still want me to carry it out.';
const STOPPED = 'Operation interrupted.';
const row = (role: string, text: string, more: Partial<TranscriptMessage> = {}): TranscriptMessage => ({ role, text, ...more } as TranscriptMessage);

describe('the engine\'s own sentence for a turn it cut short', () => {
  it('is known only when it is the whole answer, because a bot may quote it', () => {
    expect(isCut(CUT)).toBe(true);
    expect(isCut('The log says: ' + CUT)).toBe(false);
    expect(isCut(CUT + ' That is what I saw.')).toBe(false);
    expect(stoppedWords('kai', STOPPED)).toBe(true);
    expect(stoppedWords('kai', 'It printed "' + STOPPED + '"')).toBe(false);
  });
});

describe('a stored conversation read back', () => {
  it('shows what was said, and nothing the engine keeps hidden', () => {
    const said = threadFrom([row('user', 'hello'), row('assistant', 'for the model only', { display_kind: 'hidden' } as never), row('assistant', 'hi')], 'kai', 'p');
    expect(said.map((m) => (m.kind === 'text' ? m.text : m.kind))).toEqual(['hello', 'hi']);
  });
});
