// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { beginReplay, ledger, putOffParts, saveBeat, savedBeat, startParts, writeLedger } from './ledger';

describe('the first run’s record when setup has run', () => {
  beforeEach(() => { localStorage.clear(); });

  it('starts both parts on a computer with no record', () => {
    startParts(false);
    expect(ledger()).toEqual({ sessions: 'careful', bots: 'todo' });
  });

  it('puts both parts off when setup was skipped', () => {
    startParts(true);
    expect(ledger()).toEqual({ sessions: 'skipped', bots: 'later' });
  });

  it('never starts a finished part over', () => {
    writeLedger({ sessions: 'done', bots: 'done' }); saveBeat(4);
    startParts(false);
    expect(ledger()).toEqual({ sessions: 'done', bots: 'done' });
    expect(savedBeat()).toBe(4);
    startParts(true);
    expect(ledger()).toEqual({ sessions: 'done', bots: 'done' });
  });

  it('starts a part that was put off, as it did', () => {
    writeLedger({ sessions: 'skipped', bots: 'later' });
    startParts(false);
    expect(ledger()).toEqual({ sessions: 'careful', bots: 'todo' });
  });

  it('plays both parts when the first run is asked for again, and leaves the record finished', () => {
    writeLedger({ sessions: 'done', bots: 'done' });
    beginReplay(); startParts(false);
    expect(ledger()).toEqual({ sessions: 'careful', bots: 'todo' });
    putOffParts();
    expect(ledger()).toEqual({ sessions: 'done', bots: 'done' });
  });

  it('keeps a finished part beside one that is not', () => {
    writeLedger({ sessions: 'done', bots: 'later' });
    startParts(false);
    expect(ledger()).toEqual({ sessions: 'done', bots: 'todo' });
  });
});
