import { describe, expect, it } from 'vitest';
import { keepForDiagnostics, keptLines } from './kept';

describe('what is kept for Diagnostics', () => {
  it('keeps the latest line of each fact, and forgets a fact that is no longer true', () => {
    keepForDiagnostics('engine', 'one');
    keepForDiagnostics('unpriced models', 'a');
    keepForDiagnostics('engine', 'two');
    expect(keptLines()).toEqual(['engine: two', 'unpriced models: a']);
    keepForDiagnostics('unpriced models', '');
    expect(keptLines()).toEqual(['engine: two']);
  });
});
