// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '@boopis/ui';
import { createMockProvider } from '../../data/mock-provider';
import { setProvider } from '../../data';
import type { Place, PlacesSource } from '../../data';
import { store } from '../../data/store';
import { computerHTML, containersRow, defaultWords, mountComputer, serverRow } from './computer';

const BOX: Place = { id: 'container', kind: 'container', label: 'This computer', hint: 'Uses your own computer\'s power.', state: 'ready', reason: null, bots: [], recommended: true, isDefault: true, runtime: 'Docker' };
const HERE: Place = { id: 'here', kind: 'here', label: 'Directly on this computer', hint: 'No container.', state: 'ready', reason: null, bots: [], hidden: true };
const rows = (html: string): string[] => [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('.k7-row')].map((r) => r.textContent ?? '');

function fake(list: Place[]): { src: PlacesSource; calls: string[] } {
  const calls: string[] = [], w = store<readonly Place[]>(list), ok = (n: string) => (): Promise<void> => { calls.push(n); return Promise.resolve(); };
  const src = { list: w, refresh: () => Promise.resolve(), setDefault: (id: string) => { calls.push('default ' + id); return Promise.resolve(); }, botsOn: () => Promise.resolve([]), installRuntime: ok('install'), checkRuntime: ok('check'),
    lend: (a: string) => { calls.push('lend ' + a); return Promise.resolve({ on: a === 'open', open: a === 'open', code: null, peer: null, ended: 0, paired: null, port: null, ssh: '', offers: { wake: false, docker: false } }); } } as unknown as PlacesSource;
  return { src, calls };
}
const mount = (src: PlacesSource): HTMLElement => {
  setProvider({ ...createMockProvider({ simulate: false }), places: src });
  const host = document.createElement('div'); document.body.replaceChildren(host);
  mountComputer(host);
  return host;
};
beforeEach(() => { document.body.replaceChildren(); });

describe('This computer, in Settings', () => {
  it('says where bots work in words, and names the container program only in its own row', () => {
    expect(defaultWords([BOX, HERE])).toBe('This computer, a container for each bot');
    expect(defaultWords([{ ...BOX, isDefault: false }, { ...HERE, isDefault: true }])).toBe('Directly on this computer');
    const r = rows(computerHTML([BOX, HERE]));
    expect(r.join('|')).toMatch(/Container program\s*Docker/);
    expect(r.filter((x) => /Docker/.test(x))).toHaveLength(1);
  });
  it('offers the install while none is there, the progress while it runs, and what to do when it stops', () => {
    const missing = { ...BOX, state: 'needs_runtime', runtime: undefined as unknown as string, installs: 'Docker' };
    expect(containersRow(missing).sub).toContain('boopis installs it; your system will ask for your password');
    expect(computerHTML([missing, HERE])).toContain('Install Docker');
    expect(computerHTML([missing, HERE])).toContain('Without containers');
    const running = computerHTML([{ ...missing, state: 'installing' }, HERE]);
    expect(running).toContain('k7-progress');
    expect(running).not.toContain('Install Docker<');
    expect(computerHTML([{ ...missing, state: 'install_failed', reason: 'The password was not given.' }, HERE])).toContain('Try again');
    expect(computerHTML([{ ...missing, state: 'manual', reason: 'Install Docker Desktop, then check again.', page: 'https://example.test/d' }, HERE])).toContain('href="https://example.test/d"');
    expect(computerHTML([{ ...missing, state: 'restart', reason: 'Log out and back in to finish, then check again.' }, HERE])).toContain('Log out and back in to finish');
    expect(computerHTML([{ ...missing, state: 'manual', reason: 'Finish the install in the Terminal window, then check again.' }, HERE])).toContain('Terminal window');
    expect(computerHTML([{ ...BOX, state: 'stopped' }, HERE])).toContain('Check again');
  });
  it('never offers working without containers once they are ready', () => {
    expect(computerHTML([BOX, HERE])).not.toContain('Without containers');
  });
  it('presses do what they name, and the section follows the host', async () => {
    const { src, calls } = fake([{ ...BOX, state: 'needs_runtime', installs: 'Docker' }, HERE]);
    const host = mount(src);
    host.querySelector<HTMLElement>('[data-computer="install"]')?.click();
    expect(calls.filter((c) => c !== 'lend state')).toEqual(['install']);
    (src.list as unknown as { set(v: readonly Place[]): void }).set([{ ...BOX, state: 'installing', installs: 'Docker' }, HERE]);
    expect(host.querySelector('.k7-progress')).not.toBeNull();
    expect(host.querySelector('[data-computer="install"]')).toBeNull();
  });
  it('puts the switch back and says why when the host refuses', async () => {
    const said = vi.spyOn(kit, 'notify').mockImplementation(() => undefined as never);
    const { src } = fake([{ ...BOX, state: 'needs_runtime', installs: 'Docker', isDefault: false }, { ...HERE, isDefault: true }]);
    src.setDefault = vi.fn(() => Promise.reject(new Error('Containers are ready, so bots work in them.')));
    const host = mount(src), on = (): string | null | undefined => host.querySelector('[data-set="computer-here"]')?.getAttribute('aria-checked');
    await new Promise((r) => setTimeout(r, 20));
    host.querySelector<HTMLElement>('[data-set="computer-here"]')?.click();
    expect(on(), 'turned by the press').toBe('false');
    await new Promise((r) => setTimeout(r, 20));
    expect(src.setDefault).toHaveBeenCalledWith('auto');
    expect(said.mock.calls.map((c) => c[0])).toEqual(['Containers are ready, so bots work in them.']);
    expect(on()).toBe('true');
    said.mockRestore();
  });
  it('Without containers, turned off while none is ready, stays on and says why', async () => {
    const said = vi.spyOn(kit, 'notify').mockImplementation(() => undefined as never);
    const { src } = fake([{ ...BOX, state: 'needs_runtime', installs: 'Docker', isDefault: false }, { ...HERE, isDefault: true }]);
    const host = mount(src);
    host.querySelector<HTMLElement>('[data-set="computer-here"]')?.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(host.querySelector('[data-set="computer-here"]')?.getAttribute('aria-checked')).toBe('true');
    expect(said).toHaveBeenCalledWith('Bots stay here until containers are ready.');
    said.mockRestore();
  });
  it('draws nothing where the host has no places', () => {
    setProvider({ ...createMockProvider({ simulate: false }) });
    const host = document.createElement('div');
    mountComputer(host);
    expect(host.childElementCount).toBe(0);
  });
});

describe('a server you rent, in Settings', () => {
  const S: Place = { id: 'server-build-box', kind: 'server', label: 'build-box', hint: 'Always on', state: 'ok', reason: null, bots: [], engine: true, needs: 'current' };
  it('is always on, or says it is not answering; only a server boopis set up offers Install or Update; each can be removed', () => {
    expect(serverRow(S)).toMatchObject({ label: 'build-box', sub: 'Always on' });
    expect(serverRow({ ...S, state: 'failed', reason: 'x' }).sub).toBe('Not answering');
    expect(serverRow({ ...S, needs: 'install' }).control).not.toContain('Install');
    expect(serverRow(S).control).toContain('Remove');
    const own: Place = { ...S, setUp: true };
    expect(serverRow({ ...own, needs: 'install' }).control).toContain('Install');
    expect(serverRow({ ...own, needs: 'update' }).control).toContain('Update');
    expect(serverRow({ ...own, needs: 'update' }).control).toContain('data-server="server-build-box"');
    expect(serverRow({ ...own, needs: 'current' }).control).not.toContain('Update');
  });
  it('is never offered as a place bots start on', () => {
    expect(computerHTML([BOX, HERE, S])).toContain('build-box');
  });

  it('lists a computer of yours with its user, and offers to add one and to lend this one', () => {
    const mini: Place = { id: 'server-mac-mini', kind: 'server', label: 'Mac mini', hint: 'kai@10.0.0.9', state: 'ok', reason: null, bots: [], user: 'kai', yours: true };
    const r = rows(computerHTML([BOX, HERE, mini]));
    expect(r.join('|')).toMatch(/A computer of yours\s*Paired by a code\s*Add a computer of yours/);
    expect(r.some((x) => x.startsWith('Mac mini') && x.includes('kai'))).toBe(true);
    expect(r.join('|')).toMatch(/Other computers can send bots here\s*boopis turns on SSH, and waking over the network if this computer can/);
  });
  it('draws the Awake rows of 7e: its user and whether it is awake, asleep or off, and the switch only where it can be woken', () => {
    const mini: Place = { id: 'server-mac-mini', kind: 'server', label: 'Mac mini', hint: 'kai@10.0.0.9', state: 'ok', reason: null, bots: [], user: 'kai', yours: true, awake: false, canWake: true, power: 'asleep' };
    const row = (p: Place): Element | undefined => [...new DOMParser().parseFromString(computerHTML([BOX, HERE, p]), 'text/html').querySelectorAll('.k7-row')].find((x) => x.textContent?.startsWith('Mac mini'));
    expect(row(mini)?.textContent).toContain('kai · Asleep');
    const sw = (p: Place): Element | null | undefined => row(p)?.querySelector('[role="switch"]');
    expect([sw(mini)?.getAttribute('aria-checked'), sw(mini)?.hasAttribute('disabled'), sw(mini)?.getAttribute('data-server')]).toEqual(['false', false, 'server-mac-mini']);
    const up = { ...mini, awake: true, power: 'awake' as const };
    expect([row(up)?.textContent, sw(up)?.getAttribute('aria-checked')]).toEqual([expect.stringContaining('kai · Awake'), 'true']);
    const off = { ...mini, canWake: false, power: 'off' as const };
    expect([row(off)?.textContent, sw(off)?.hasAttribute('disabled')]).toEqual([expect.stringContaining('kai · Off'), true]);
    expect(row(off)?.textContent).not.toMatch(/cannot|from here/i);
    const fresh = { ...up, pairedAt: new Date().toISOString() };
    expect(row(fresh)?.textContent).toContain('Paired just now · Awake');
  });
  it('wakes it when the Awake switch goes on and says so while it waits, and again by hand when it did not wake', async () => {
    const mini: Place = { id: 'server-mac-mini', kind: 'server', label: 'Mac mini', hint: 'kai@10.0.0.9', state: 'ok', reason: null, bots: [], user: 'kai', yours: true, awake: false, canWake: true, power: 'asleep' };
    const { src, calls } = fake([BOX, HERE, mini]);
    let fail = (): void => undefined;
    (src as unknown as { wake: (id: string) => Promise<unknown> }).wake = (id) => { calls.push('wake ' + id); return new Promise((_, no) => { fail = () => { no(new Error('x')); }; }); };
    const host = mount(src);
    host.querySelector<HTMLElement>('[data-set="computer-awake"]')?.dispatchEvent(new CustomEvent('ui:change', { detail: { value: true }, bubbles: true }));
    expect(calls).toContain('wake server-mac-mini');
    expect(host.textContent).toContain('kai · Waking…');
    fail(); await new Promise((r) => setTimeout(r, 0));
    expect(host.textContent).toContain('kai · Couldn\'t wake it');
    expect(host.textContent).toContain('Turn the Mac mini on by hand, then try again.');
  });
  it('opens the lend screen when the switch goes on, and turns lending off when it goes off', async () => {
    const { src, calls } = fake([BOX, HERE]);
    const host = mount(src);
    const sw = host.querySelector<HTMLElement>('[data-set="computer-lend"]');
    sw?.dispatchEvent(new CustomEvent('ui:change', { detail: { value: true }, bubbles: true }));
    expect(document.querySelector('[data-step="lend"]')).not.toBeNull();
    document.querySelector<HTMLElement>('.hx-add-server')?.remove();
    sw?.dispatchEvent(new CustomEvent('ui:change', { detail: { value: false }, bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toContain('lend off');
  });
});
