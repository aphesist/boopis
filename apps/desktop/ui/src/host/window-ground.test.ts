import { describe, expect, it } from 'vitest';
import { groundWriter, windowThemeNow } from './window-ground';
import type { GroundHost } from './window-ground';
import type { WindowTheme } from './bindings';

function host(saved?: WindowTheme): GroundHost & { writes: WindowTheme[]; gets: number } {
  const h = { writes: [] as WindowTheme[], gets: 0, now: saved,
    get: () => { h.gets++; return Promise.resolve(h.now ? { window_theme: h.now } : {}); },
    set: (t: WindowTheme) => { h.writes.push(t); h.now = t; return Promise.resolve(); } };
  return h;
}

describe('the theme the host paints the next launch with', () => {
  it('is the system\'s while the app follows it, else the theme in force', () => {
    expect(windowThemeNow(true, 'light')).toBe('system');
    expect(windowThemeNow(true, 'dark')).toBe('system');
    expect(windowThemeNow(false, 'light')).toBe('light');
    expect(windowThemeNow(false, 'dark')).toBe('dark');
  });
  it('writes a saved light theme to a host that has none, and nothing to one that already has it', async () => {
    const a = host();
    await groundWriter(a, () => 'light')();
    expect(a.writes).toEqual(['light']);
    const b = host('light');
    await groundWriter(b, () => 'light')();
    expect(b.writes).toEqual([]);
  });
  it('the default is dark: a host with no setting needs no write for a dark app', async () => {
    const a = host();
    await groundWriter(a, () => 'dark')();
    expect(a.writes).toEqual([]);
  });
  it('follows a change and asks the host once for each, not again for the same choice', async () => {
    const a = host('dark');
    let want: WindowTheme = 'dark';
    const write = groundWriter(a, () => want);
    await write();
    want = 'light'; await write(); await write();
    want = 'system'; await write();
    want = 'dark'; await write();
    expect(a.writes).toEqual(['light', 'system', 'dark']);
    expect(a.gets).toBe(1);
  });
  it('a failed write is tried again by the next change, not remembered as saved', async () => {
    let fail = true;
    const a: GroundHost = { get: () => Promise.resolve({}), set: () => (fail ? Promise.reject(new Error('no')) : Promise.resolve()) };
    const writes: string[] = [];
    const wrapped: GroundHost = { get: a.get, set: (t) => { writes.push(t); return a.set(t); } };
    const write = groundWriter(wrapped, () => 'light');
    await write();
    fail = false;
    await write();
    expect(writes).toEqual(['light', 'light']);
  });
  it('writes one at a time: a choice made while one is being written follows it, so the last one stands', async () => {
    let want: WindowTheme = 'light', running = 0, most = 0;
    const open: (() => void)[] = [], writes: string[] = [];
    const write = groundWriter({ get: () => Promise.resolve({}), set: async (t) => { most = Math.max(most, ++running); await new Promise<void>((r) => { open.push(r); }); writes.push(t); running--; } }, () => want);
    const settle = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
    const all = [write()];
    await settle();
    want = 'system'; all.push(write());
    await settle();
    open.shift()?.(); await settle(); open.shift()?.();
    await Promise.all(all);
    expect(most).toBe(1);
    expect(writes).toEqual(['light', 'system']);
  });
});
