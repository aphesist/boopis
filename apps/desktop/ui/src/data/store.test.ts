import { describe, expect, it } from 'vitest';
import { emitter, store } from './store';

describe('a value that is watched', () => {
  it('reaches every subscriber, each value in turn, first subscriber first, until it leaves', () => {
    const s = store(0), seen: string[] = [];
    const off = s.subscribe((v) => { seen.push('a' + String(v)); });
    s.subscribe((v) => { seen.push('b' + String(v)); });
    s.set(1); s.set(1); s.update((v) => v + 1);
    off(); s.set(3);
    expect(seen).toEqual(['a1', 'b1', 'a1', 'b1', 'a2', 'b2', 'b3']);
  });
  it('a subscriber that leaves while it is told keeps nobody else from hearing it', () => {
    const e = emitter<number>(), seen: string[] = [];
    const off = e.subscribe(() => { off(); seen.push('a'); });
    e.subscribe(() => { seen.push('b'); });
    e.emit(1); e.emit(2);
    expect(seen).toEqual(['a', 'b', 'b']);
  });
});
