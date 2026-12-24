import { describe, expect, it } from 'vitest';
import { keepForDiagnostics, keptLines } from './kept';

describe('what is kept for Diagnostics', () => {
  it('keeps the latest line of each fact, and forgets a fact that is no longer true', () => {
    keepForDiagnostics('engine', 'one');
    keepForDiagnostics('unpriced models', 'some model');
    keepForDiagnostics('engine', 'two');
    expect(keptLines()).toHaveLength(2);
    expect(keptLines()[0]).toMatch(/engine.*two$/);
    expect(keptLines().join()).not.toContain('one');
    keepForDiagnostics('unpriced models', '');
    expect(keptLines()).toHaveLength(1);
    expect(keptLines()[0]).toContain('two');
  });
});
