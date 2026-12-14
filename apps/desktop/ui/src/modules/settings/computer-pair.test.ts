// @vitest-environment jsdom
/* A computer of yours: the stories' words per step, the code shown on both and compared, and the flow over the places source. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LendState, PlacesSource } from '../../data/places';
import { pairBody, pairDialog, spaced, yoursSetup } from './computer-pair';
import { openLend, openPair } from './computer-pair-flow';

const text = (html: string): string => new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
const tick = async (): Promise<void> => { await new Promise((r) => setTimeout(r, 0)); };
const press = (label: string): void => { [...document.querySelectorAll<HTMLButtonElement>('.k7-dialog__foot .k7-btn')].find((b) => b.textContent?.trim() === label)?.click(); };
const src = (o: Partial<PlacesSource>): PlacesSource => o as unknown as PlacesSource;
const LEND: LendState = { on: true, open: true, code: '418207', peer: null, ended: 0, paired: null, port: 47077, ssh: 'done' };
beforeEach(() => { document.body.replaceChildren(); });

describe('the steps of pairing', () => {
  it('say what the stories say', () => {
    const wait = text(pairDialog('wait'));
    for (const w of ['Add a computer of yours', 'A Mac mini, an old laptop: any computer of yours that stays on. boopis on it sets it up for you.', 'Install boopis on it', 'The same app as this one', 'Choose Lend this computer', 'In its first run, or in its Settings, General', 'Check the code', 'Both computers show the same one', 'On another network?', 'Cancel']) expect(wait).toContain(w);
    const lend = text(pairDialog('lend'));
    for (const w of ['Lend this computer', 'Bots from your work laptop will work here. boopis will:', 'Turn on SSH', 'So your work laptop can reach this computer', 'Your system will ask for your password.', 'Not now', 'Yes, lend it']) expect(lend).toContain(w);
    const here = text(pairDialog('code-here', { name: 'Mac mini', code: '418207' }));
    for (const w of ['Pair with the Mac mini?', 'Check that the Mac mini shows this code too.', '418 207', 'They don\'t match', 'They match']) expect(here).toContain(w);
    const there = text(pairDialog('code-there', { peer: 'your work laptop', code: '418207' }));
    for (const w of ['Pair with your work laptop?', 'Check that your work laptop shows this code too.', '418 207']) expect(there).toContain(w);
    const addr = text(pairDialog('address', { name: 'Mac mini', address: '198.51.100.7' }));
    for (const w of ['On another network, boopis reaches it by its address, as it reaches a server. It has to be on.', 'Then both computers show a code. boopis on it shares its key once the codes match.', 'Connect', 'Back']) expect(addr).toContain(w);
    expect(text(pairDialog('tailnet', { tailnet: 'mac-mini' }))).toContain('On your tailnet, seen through Tailscale');
  });
  it('write no line the stories do not draw: nothing of Docker or waking is promised', () => {
    const all = text(pairDialog('lend') + pairDialog('wait') + yoursSetup());
    expect(all).not.toMatch(/Docker|wake|waking/i);
  });
  it('show the code on both computers, with no field to type it in', () => {
    expect(pairBody('code-here', { name: 'Mac mini', code: '418207' })).not.toContain('data-pair="code"');
    expect(text(pairBody('code-here', { name: 'Mac mini', code: '418207' }))).toContain('418 207');
    expect(pairBody('code-there', { peer: 'x', code: '000123' })).not.toContain('data-pair="code"');
    expect([spaced('418207'), spaced('41')]).toEqual(['418 207', '41']);
  });
});

describe('this computer', () => {
  it('finds the lent one, shows the code it gets, answers yes and closes when the pair is done', async () => {
    let done = (): void => undefined;
    const pair = vi.fn(() => new Promise<unknown>((r) => { done = () => { r({}); }; }));
    const pairing = vi.fn((a: string) => Promise.resolve({ step: 'code', code: a === 'state' ? '418207' : null }));
    openPair(src({ discover: vi.fn(() => Promise.resolve([{ name: 'Mac mini', address: '192.168.1.20' }])), pair, pairing } as unknown as Partial<PlacesSource>));
    await tick();
    expect(pair).toHaveBeenCalledWith('192.168.1.20', 'Mac mini');
    expect(document.querySelector('[data-step="code-here"]')?.textContent).toContain('Pair with the Mac mini?');
    await new Promise((r) => setTimeout(r, 900));
    expect(document.querySelector('[data-step="code-here"] .k7-mono')?.textContent).toBe('418 207');
    expect(document.querySelector('[data-pair="code"]')).toBeNull();
    press('They match'); await tick();
    expect(pairing).toHaveBeenCalledWith('yes');
    done(); await tick();
    expect(document.querySelector('.hx-add-server')).toBeNull();
  });
  it('takes an address and a name when it is on another network, and "They don\'t match" ends the attempt', async () => {
    const pair = vi.fn(() => new Promise<unknown>(() => undefined));
    const pairing = vi.fn(() => Promise.resolve({ step: 'connecting', code: null }));
    openPair(src({ discover: vi.fn(() => new Promise(() => undefined)), pair, pairing } as unknown as Partial<PlacesSource>));
    document.querySelector<HTMLButtonElement>('[data-pair-other]')?.click();
    const set = (id: string, v: string): void => { const i = document.querySelector<HTMLInputElement>('[data-pair="' + id + '"]'); if (i) i.value = v; };
    set('name', 'Mac mini'); set('address', '198.51.100.7'); press('Connect');
    expect(pair).toHaveBeenCalledWith('198.51.100.7', 'Mac mini');
    expect(document.querySelector('[data-step="code-here"]')).not.toBeNull();
    press('They don\'t match');
    expect(pairing).toHaveBeenCalledWith('no');
    expect(document.querySelector('.hx-add-server')).toBeNull();
  });
});

describe('the lent computer', () => {
  it('opens its window on the yes, shows the code once a computer asks, and answers for the codes', async () => {
    const lend = vi.fn(() => Promise.resolve({ ...LEND }));
    openLend(src({ lend } as unknown as Partial<PlacesSource>), () => undefined);
    press('Yes, lend it'); await tick();
    expect(lend).toHaveBeenCalledWith('open');
    expect(document.querySelector('[data-step="code-there"] .k7-mono')?.textContent).toBe('418 207');
    press('They match'); await tick();
    expect(lend).toHaveBeenCalledWith('yes', '418207');
    press('They don\'t match'); await tick();
    expect(lend).toHaveBeenCalledWith('no', '418207');
  });
  it('"Not now" closes it and asks for nothing', () => {
    const lend = vi.fn();
    const done = vi.fn();
    openLend(src({ lend } as unknown as Partial<PlacesSource>), done);
    press('Not now');
    expect([lend.mock.calls.length, done.mock.calls.length, document.querySelector('.hx-add-server')]).toEqual([0, 1, null]);
  });
});
