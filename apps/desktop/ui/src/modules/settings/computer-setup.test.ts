// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Place, PlacesSource, SetupState } from '../../data/places';
import { nameOf, openAddServer, serverBody, serverDialog } from './computer-setup';

const PLACE: Place = { id: 'server-build-box', kind: 'server', label: 'build-box', hint: 'Always on', state: 'install', reason: null, bots: [], engine: true, needs: 'install' };
const text = (html: string): string => new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
const tick = async (): Promise<void> => { await new Promise((r) => setTimeout(r, 0)); };
const src = (o: Partial<PlacesSource>): PlacesSource => o as unknown as PlacesSource;
const press = (label: string): void => { [...document.querySelectorAll<HTMLButtonElement>('.k7-dialog__foot .k7-btn')].find((b) => b.textContent?.trim() === label)?.click(); };
const type = (id: string, v: string): void => { const i = document.querySelector<HTMLInputElement>('[data-add="' + id + '"]'); if (i) i.value = v; };
const state = (o: Partial<SetupState>): SetupState => ({ state: 'running', stage: null, done: 0, total: 3, reason: null, ...o });
beforeEach(() => { document.body.replaceChildren(); });

describe('the steps of adding a server', () => {
  it('say what the design says, with the name typed', () => {
    expect(text(serverBody('address'))).toContain('A server you rent. Bots there keep working when this computer is off.');
    expect(text(serverBody('address'))).toContain('A bot there keeps its conversations, memory and keys on that server.');
    expect(text(serverBody('password', { name: 'b.example.org' }))).toContain('To set up b.example.org, boopis needs its password once.');
    expect(text(serverBody('password', { name: 'b' }))).toContain('Password');
    expect(text(serverBody('password', { name: 'b' }))).toContain('Use a key file');
    expect(text(serverBody('password', { name: 'b', error: 'That password didn\'t work.' }))).toContain('That password didn\'t work.');
    expect(text(serverBody('failed'))).toContain('Setup didn\'t finish.');
    expect(serverDialog('failed')).toContain('Try again');
    expect(text(serverBody('setting-up', { name: 'build-box', setup: state({ done: 1 }) }))).toContain('Setting up build-box. This takes a few minutes.');
    expect(text(serverBody('added', { name: 'build-box' }))).toContain('build-box is ready. Its bots run there, each in its own computer.');
    expect(text(serverBody('added', { name: 'build-box', bots: ['Iris', 'Moss'] }))).toMatch(/Bots here\s*Iris\s*Moss/);
    expect(text(serverDialog('install', { name: 'build-box' }))).toContain('Install boopis on build-box?');
    expect(text(serverDialog('update', { name: 'build-box' }))).toContain('Update boopis on build-box?');
  });
  it('names a server by its host', () => {
    expect([nameOf('b.example.org'), nameOf('deploy@b.example.org:2222'), nameOf('')]).toEqual(['b.example.org', 'b.example.org', 'this server']);
  });
});

describe('the add dialog', () => {
  it('takes only the address when the person\'s own keys get in, and shows the rows until it is ready', async () => {
    const asked: string[] = [];
    const states = [state({ done: 1 }), state({ state: 'done', done: 3 })];
    vi.useFakeTimers();
    try {
      openAddServer(src({
        connect: vi.fn((a: string, o?: { password?: string }) => { asked.push(a + ' ' + JSON.stringify(o ?? null)); return Promise.resolve({ id: 'server-b', step: 'working' as const }); }),
        setupState: () => Promise.resolve(states.length > 1 ? states.shift() as SetupState : states[0] as SetupState),
        serverBots: vi.fn(() => Promise.resolve(['Iris']))
      }));
      type('address', 'deploy@b.example.org:2222'); press('Add'); await vi.advanceTimersByTimeAsync(0);
      expect(asked).toEqual(['deploy@b.example.org:2222 null']);
      expect(document.body.textContent).toContain('Setting up b.example.org.');
      await vi.advanceTimersByTimeAsync(3500);
      expect(document.body.textContent).toContain('b.example.org is ready.');
      expect(document.body.textContent).toContain('Iris');
      press('Done');
      expect(document.querySelector('.hx-add-server')).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it('asks for the password only when the host says so, uses it once and never puts it back', async () => {
    const calls: unknown[] = [];
    const connect = vi.fn((_a: string, o?: { password?: string }) => { calls.push(o ?? null); return Promise.resolve(o?.password ? { id: 'server-b', step: 'ready' as const } : { id: 'server-b', step: 'password' as const }); });
    openAddServer(src({ connect }));
    type('address', 'b.example.org'); press('Add'); await tick();
    expect(document.body.textContent).toContain('To set up b.example.org, boopis needs its password once.');
    type('password', 'p4ss-w0rd'); press('Set it up'); await tick();
    expect(calls).toEqual([null, { password: 'p4ss-w0rd' }]);
    expect(document.body.innerHTML).not.toContain('p4ss-w0rd');
    expect(document.querySelector('.hx-add-server')).toBeNull();
  });
  it('empties the password field as the password is read, and draws it empty when it asks again', async () => {
    let refuse: (e: Error) => void = () => undefined;
    openAddServer(src({ connect: (_a: string, o?: { password?: string }) => (o?.password ? new Promise<never>((_ok, no) => { refuse = no; }) : Promise.resolve({ id: 'server-b', step: 'password' as const })) }));
    type('address', 'b.example.org'); press('Add'); await tick();
    const field = (): string | undefined => document.querySelector<HTMLInputElement>('[data-add="password"]')?.value;
    type('password', 'p4ss-w0rd'); press('Set it up');
    expect(field()).toBe('');
    refuse(new Error('That password didn\'t work.')); await tick();
    expect(field()).toBe('');
  });
  it('says a wrong password in the lead\'s words and asks again; a key file goes as a path', async () => {
    const connect = vi.fn((_a: string, o?: { password?: string; keyFile?: string }) =>
      o?.password ? Promise.reject(new Error('That password didn\'t work.')) : o?.keyFile ? Promise.resolve({ id: 'server-b', step: 'ready' as const }) : Promise.resolve({ id: 'server-b', step: 'password' as const }));
    openAddServer(src({ connect }));
    type('address', 'b.example.org'); press('Add'); await tick();
    type('password', 'nope'); press('Set it up'); await tick();
    expect(document.body.textContent).toContain('That password didn\'t work.');
    expect(document.body.innerHTML).not.toContain('nope');
    const file = document.querySelector<HTMLElement>('[data-add-file]');
    expect(file?.tagName).toBe('BUTTON');
    expect(file?.textContent).toContain('Use a key file');
    file?.click();
    type('keyfile', '/home/me/.ssh/id_x'); press('Set it up'); await tick();
    expect(connect).toHaveBeenLastCalledWith('b.example.org', { keyFile: '/home/me/.ssh/id_x' });
  });
  it('goes back to the password when setup finds it wrong, and offers Try again when setup did not finish', async () => {
    vi.useFakeTimers();
    try {
      let next = state({ state: 'failed', reason: 'wrong_password' });
      openAddServer(src({ connect: () => Promise.resolve({ id: 'server-b', step: 'working' as const }), setupState: () => Promise.resolve(next) }));
      type('address', 'b.example.org'); press('Add'); await vi.advanceTimersByTimeAsync(1100);
      expect(document.body.textContent).toContain('That password didn\'t work.');
      press('Back'); await vi.advanceTimersByTimeAsync(0);
      next = state({ state: 'failed', reason: null });
      type('address', 'b.example.org'); press('Add'); await vi.advanceTimersByTimeAsync(1100);
      expect(document.body.textContent).toContain('Setup didn\'t finish.');
      expect(document.body.textContent).not.toContain('wrong');
      next = state({ done: 1 }); press('Try again'); await vi.advanceTimersByTimeAsync(1100);
      expect(document.body.textContent).toContain('Setting up b.example.org.');
    } finally { vi.useRealTimers(); }
  });
  it('shows what the host says when the server cannot be reached', async () => {
    openAddServer(src({ connect: () => Promise.reject(new Error('The server did not answer.')) }));
    type('address', 'nowhere.example.org'); press('Add'); await tick();
    expect(document.body.textContent).toContain('The server did not answer.');
  });
  it('puts boopis on a server that lacks it, and closes', async () => {
    const installPlugin = vi.fn(() => Promise.resolve());
    openAddServer(src({ installPlugin }), { place: PLACE, step: 'install' });
    press('Install'); await tick();
    expect(installPlugin).toHaveBeenCalledWith('server-build-box');
    expect(document.querySelector('.hx-add-server')).toBeNull();
  });
});
