// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kit, markdown, orbHtml } from '@boopis/ui';
import { on } from '../../core/bus';
import { setProvider } from '../../data';
import type { DataProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { DictationEvent, FileDrag } from '../../data/provider';
import { NO_PLACE, VOICE_LATER, composeTools, later, mentionChips, micUnavailable, voiceNeedsSetup } from './compose';

const tick = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
let slot: HTMLElement, heard: ((e: DictationEvent) => void) | null, cancelled: number, started: Array<string | null>, provider: DataProvider;
function mount(running = false): HTMLElement {
  slot.replaceChildren(kit.composer({ kind: 'bot', placeholder: 'Message kai', voiceSetup: voiceNeedsSetup(), micOff: micUnavailable(), running }));
  return slot.querySelector('.k7-composer') as HTMLElement;
}
const notice = (): HTMLElement | null => document.querySelector<HTMLElement>('.k7-notice[data-floating]');
const text = (): HTMLElement => slot.querySelector('.k7-composer__text') as HTMLElement;
beforeEach(() => {
  heard = null; cancelled = 0; started = [];
  const p = createMockProvider({ simulate: false });
  provider = {
    ...p,
    files: { ...p.files, pick: () => Promise.resolve([{ name: 'notes.md', kind: 'file', path: '/work/notes.md' }, { name: 'plan.txt', kind: 'file' }]) },
    dictation: { start: (o, on) => { started.push(o.botId); heard = on; return () => { cancelled++; heard = null; }; } }
  };
  setProvider(provider);
  document.body.replaceChildren();
  slot = document.createElement('div');
  document.body.append(slot);
  composeTools(slot, { botId: () => 'kai' });
});

describe('a file in a message', () => {
  const drawn = (text: string): string => { const p = document.createElement('p'); p.innerHTML = markdown.plain(text, {}); return p.textContent ?? ''; };
  it('is drawn by its name, as the composer\'s chip had it, never by its path', () => {
    expect(drawn('read @/home/jo/work/notes.md, then @~/plan.txt')).toBe('read @notes.md, then @plan.txt');
    expect(drawn('read ' + markdown.fileWords('/home/jo/my work/the notes.md') + ' now')).toBe('read @the notes.md now');
    expect(drawn('me@/x and a/b @ 5pm')).toBe('me@/x and a/b @ 5pm');
  });
  it('is the same chip in a draft drawn again', () => {
    expect(mentionChips('see @/work/notes.md ', {}).map((c) => [c.at, c.text])).toEqual([[4, '@/work/notes.md']]);
  });
});

describe('a composer\'s controls', () => {
  it('"+" asks the host for files and writes each as an "@" reference (its path where the host gave one)', async () => {
    mount();
    (slot.querySelector('[data-plus]') as HTMLElement).click();
    await tick();
    expect(text().textContent).toBe('@/work/notes.md @plan.txt ');
    expect(slot.querySelector('.k7-composer')?.hasAttribute('data-typed')).toBe(true);
  });
  it('a file added right after a word stands apart from it, so the message can tell the file', async () => {
    mount();
    text().focus();
    kit.composerInsert(slot, 'look at this');
    (slot.querySelector('[data-plus]') as HTMLElement).click();
    await tick();
    expect(text().textContent).toBe('look at this @/work/notes.md @plan.txt ');
    expect(markdown.files(text().textContent ?? '').map((f) => f.name)).toEqual(['notes.md']);
  });
  it('the mic dictates into the text for the open bot until it is switched off', () => {
    mount();
    const mic = slot.querySelector('[data-mic]') as HTMLElement;
    mic.click();
    expect(mic.getAttribute('aria-pressed')).toBe('true');
    expect(started).toEqual(['kai']);
    heard?.({ kind: 'listening' });
    heard?.({ kind: 'partial', text: 'ship' });
    expect(text().textContent).toBe('ship');
    heard?.({ kind: 'final', text: 'ship it' });
    expect(text().textContent).toBe('ship it');
    mic.click();
    expect(mic.getAttribute('aria-pressed')).toBe('false');
    expect(cancelled).toBe(1);
  });
  it('no voice model set up: the voice circle is there, says so, starts nothing, and opens a Notice whose one action is Settings at Models', () => {
    mount();
    const end = slot.querySelector('[data-send]') as HTMLElement, opened: string[] = [];
    const off = on('hx:open-settings', (d) => { opened.push(d.section); });
    expect(provider.voice).toBeUndefined();
    expect(end.hidden).toBe(false);
    expect(end.getAttribute('aria-label')).toBe('Talk needs a voice model');
    expect(end.getAttribute('data-tip')).toBe('Talk needs a voice model');
    end.click();
    const n = notice() as HTMLElement;
    expect(n).not.toBeNull();
    expect(n.getAttribute('data-kit')).toBe('Notice');
    expect(n.getAttribute('role')).toBe('dialog');
    expect(n.querySelector('.k7-notice__text')?.textContent).toBe('Voice needs a voice model');
    const acts = [...n.querySelectorAll<HTMLElement>('[data-kit~="Button"]')];
    expect(acts.map((b) => b.textContent?.trim())).toEqual(['Set up voice']);
    expect(document.activeElement).toBe(acts[0]);
    expect(end.getAttribute('aria-expanded')).toBe('true');
    expect(opened).toEqual([]);
    acts[0]!.click();
    expect(opened).toEqual(['models']);
    expect(end.getAttribute('aria-expanded')).toBe('false');
    end.click();
    expect(end.getAttribute('aria-expanded')).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(end.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(end);
    expect(opened).toEqual(['models']);
    off();
  });
  it('a build with no dictation (the provider has none): the mic is there under its own name, starts nothing, and a press opens a Notice that says so, with nothing to do and no way to the voice setup', () => {
    const { dictation: _none, ...rest } = provider;
    setProvider(rest);
    mount();
    const mic = slot.querySelector('[data-mic]') as HTMLElement, opened: string[] = [];
    const off = on('hx:open-settings', (d) => { opened.push(d.section); });
    expect(mic.hidden).toBe(false);
    expect(mic.getAttribute('aria-label')).toBe('Dictate');
    mic.click();
    expect(mic.getAttribute('aria-pressed')).toBe('false');
    expect(started).toEqual([]);
    const n = notice() as HTMLElement;
    expect(n.getAttribute('data-kit')).toBe('Notice');
    expect(n.querySelector('.k7-notice__text')?.textContent).toBe('Dictation is not available in this build');
    expect([...n.querySelectorAll<HTMLElement>('[data-kit~="Button"]')]).toEqual([]);
    expect(n.textContent).not.toMatch(/voice|model/i);
    expect(mic.getAttribute('aria-expanded')).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(mic.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(mic);
    expect(opened).toEqual([]);
    off();
  });
  it('with dictation the mic never speaks of a voice model, whether or not one is set up: it is transcription', () => {
    mount();
    const mic = slot.querySelector('[data-mic]') as HTMLElement;
    expect(provider.voice).toBeUndefined();
    expect([mic.getAttribute('aria-label'), mic.hasAttribute('aria-haspopup')]).toEqual(['Dictate', false]);
    mic.click();
    expect(mic.getAttribute('aria-pressed')).toBe('true');
    expect(notice()).toBeNull();
    mic.click();
  });
  it('what the source reports reaches the composer: the model being fetched, then an error that stops the dictation and offers "Try again", which starts it afresh', () => {
    mount();
    const mic = slot.querySelector('[data-mic]') as HTMLElement;
    mic.click();
    heard?.({ kind: 'preparing', done: 3 * 1048576, total: 57 * 1048576 });
    expect(text().getAttribute('data-placeholder')).toBe('Getting the speech model 3 of 57 MB');
    heard?.({ kind: 'error', reason: 'The speech model could not be downloaded' });
    expect([mic.getAttribute('aria-pressed'), cancelled]).toEqual(['false', 1]);
    const n = notice() as HTMLElement;
    expect(n.querySelector('.k7-notice__text')?.textContent).toBe('The speech model could not be downloaded');
    (n.querySelector('[data-value="act"]') as HTMLElement).click();
    expect([mic.getAttribute('aria-pressed'), started]).toEqual(['true', ['kai', 'kai']]);
    mic.click();
  });
  it('a voice model set up (the provider\'s voice): the circle is named Talk, a press starts talking with the open bot, another ends it; no Notice', () => {
    const talks: Array<string | null> = []; let ended = 0;
    setProvider({ ...provider, voice: { start: (o) => { talks.push(o.botId); return () => { ended++; }; } } });
    mount();
    const end = slot.querySelector('[data-send]') as HTMLElement;
    expect(end.getAttribute('aria-label')).toBe('Talk');
    expect(end.hasAttribute('aria-haspopup')).toBe(false);
    end.click();
    expect(talks).toEqual(['kai']);
    expect(notice()).toBeNull();
    end.click();
    expect(ended).toBe(1);
    expect(talks).toEqual(['kai']);
  });
  it('a voice set up while talking itself is not built: the circle says so and starts nothing', () => {
    setProvider({ ...provider, speech: { ready: { get: () => true, subscribe: () => () => undefined } } as never });
    mount();
    const opened: string[] = [], off = on('hx:open-settings', (d) => { opened.push(d.section); });
    (slot.querySelector('[data-send]') as HTMLElement).click();
    expect(notice()?.querySelector('.k7-notice__text')?.textContent).toBe(VOICE_LATER);
    expect(notice()?.querySelectorAll('[data-kit~="Button"]')).toHaveLength(0);
    expect(opened).toEqual([]);
    off();
  });
  it('a control is not shown until its feature exists, and a composer drawn again ends its dictation', () => {
    expect(later('worktree')).toBe(false);
    setProvider({ ...provider, info: { ...provider.info, later: new Set(['worktree']) as never } });
    expect(later('worktree')).toBe(true);
    const host = document.createElement('div');
    document.body.append(host);
    const tools = composeTools(host, { botId: () => 'kai' });
    host.replaceChildren(kit.composer({ kind: 'bot', placeholder: 'Message kai' }));
    (host.querySelector('[data-mic]') as HTMLElement).click();
    expect([started, cancelled]).toEqual([['kai'], 0]);
    host.replaceChildren(kit.composer({ kind: 'bot', placeholder: 'Message kai' }));
    tools.drawn();
    expect(cancelled).toBe(1);
  });
  it('with text the circle is the send, and sends', () => {
    const c = mount();
    const end = slot.querySelector('[data-send]') as HTMLElement;
    const voice = vi.fn(), send = vi.fn();
    c.addEventListener('ui:voice', voice); c.addEventListener('ui:send', (e) => { send((e as CustomEvent<{ text: string }>).detail.text); });
    kit.composerInsert(c, 'hello');
    expect(end.hidden).toBe(false);
    expect(end.getAttribute('aria-label')).toBe('Send');
    end.click();
    expect(send).toHaveBeenCalledWith('hello');
    expect(voice).not.toHaveBeenCalled();
    expect(text().textContent).toBe('');
  });
  it('Stop is its own button while it runs (the primary circle never becomes it); idle, a press of it does nothing', () => {
    const c = mount(true);
    const stop = vi.fn();
    c.addEventListener('ui:stop', stop);
    const b = slot.querySelector('[data-stop]') as HTMLElement;
    expect(b.getAttribute('aria-label')).toBe('Stop');
    expect((slot.querySelector('[data-send]') as HTMLElement).getAttribute('aria-label')).toBe('Talk needs a voice model');
    b.click();
    expect(stop).toHaveBeenCalledTimes(1);
    kit.composerRunning(c, false);
    b.click();
    expect(stop).toHaveBeenCalledTimes(1);
  });
  it('Enter sends, ctrl Enter is the second way (steer; a new session: start in the background), Shift Enter is a new line', () => {
    const c = mount();
    const send = vi.fn(), steer = vi.fn();
    c.addEventListener('ui:send', send); c.addEventListener('ui:steer', steer);
    kit.composerInsert(c, 'one');
    text().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
    expect(send).not.toHaveBeenCalled();
    text().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(steer).toHaveBeenCalledTimes(1);
    kit.composerInsert(c, 'two');
    text().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('files dropped on a composer or pasted into it', () => {
  const files = (...names: string[]): File[] => names.map((n) => new File(['x'], n));
  const give = (list: File[], via: 'drop' | 'paste'): void => { slot.querySelector('.k7-composer')?.dispatchEvent(new CustomEvent('ui:files', { bubbles: true, detail: { files: list, via } })); };
  const chips = (): Array<[string | null, string | null]> => [...text().querySelectorAll<HTMLElement>('[data-kit~="InlineChip"]')].map((c) => [c.getAttribute('data-kind'), c.getAttribute('data-words')]);
  it('each becomes the chip "+" makes of a file: its name shows, its words are the "@" reference', () => {
    mount();
    give(files('notes.md', 'shot.png'), 'drop');
    expect(chips()).toEqual([['reference', '@notes.md'], ['reference', '@shot.png']]);
    give(files('plan.txt'), 'paste');
    expect(text().textContent).toBe('@notes.md @shot.png @plan.txt ');
  });
  it('in the live app a file with no place on disk is not attached, and the app says why', () => {
    setProvider({ ...provider, info: { ...provider.info, live: true } });
    mount();
    give(files('shot.png'), 'paste');
    expect(chips()).toEqual([]);
    expect(kit.notifyText()).toBe(NO_PLACE);
  });
  it('the desktop app: the host reports the drag and the drop with the files\' paths; the composer under the pointer shows it and takes them', () => {
    let emit: (e: FileDrag) => void = () => undefined;
    setProvider({ ...provider, files: { ...provider.files, drops: { subscribe: (fn) => { emit = fn; return () => undefined; } } } });
    const other = document.createElement('div');
    document.body.append(other);
    composeTools(other, { botId: () => 'nina' });
    other.replaceChildren(kit.composer({ kind: 'bot', placeholder: 'Message nina' }));
    mount();
    const at = (el: HTMLElement, top: number): void => { el.getBoundingClientRect = () => ({ left: 0, right: 600, top, bottom: top + 60, width: 600, height: 60, x: 0, y: top, toJSON: () => ({}) }); };
    at(slot, 100); at(other, 400);
    const dropping = (el: HTMLElement): boolean => !!el.querySelector('.k7-composer')?.hasAttribute('data-drop');
    emit({ phase: 'over', x: 50, y: 120, attachments: [] });
    expect([dropping(slot), dropping(other)]).toEqual([true, false]);
    emit({ phase: 'over', x: 50, y: 420, attachments: [] });
    expect([dropping(slot), dropping(other)]).toEqual([false, true]);
    emit({ phase: 'over', x: 50, y: 300, attachments: [] });
    expect([dropping(slot), dropping(other)]).toEqual([false, false]);
    emit({ phase: 'over', x: 50, y: 120, attachments: [] });
    emit({ phase: 'drop', x: 50, y: 120, attachments: [{ name: 'notes.md', kind: 'file', path: '/work/notes.md' }] });
    expect(dropping(slot)).toBe(false);
    expect(chips()).toEqual([['reference', '@/work/notes.md']]);
    expect(other.querySelector('.k7-composer__text')?.textContent).toBe('');
    emit({ phase: 'drop', x: 50, y: 300, attachments: [{ name: 'lost.md', kind: 'file', path: '/work/lost.md' }] });
    expect(chips()).toHaveLength(1);
  });
});

describe('a file dragged over two composers', () => {
  it('goes to the one that lies on top under the pointer, and never to one that stepped aside', () => {
    let emit: (e: FileDrag) => void = () => undefined;
    setProvider({ ...provider, files: { ...provider.files, drops: { subscribe: (fn) => { emit = fn; return () => undefined; } } } });
    const card = document.createElement('div');
    document.body.append(card);
    composeTools(card, { botId: () => 'nina' });
    card.replaceChildren(kit.composer({ kind: 'dock', placeholder: 'Message nina' }));
    mount();
    for (const el of [slot, card]) el.getBoundingClientRect = () => ({ left: 0, right: 600, top: 100, bottom: 160, width: 600, height: 60 }) as DOMRect;
    const chips = (el: Element): number => el.querySelectorAll('.k7-composer__text [data-kit~="InlineChip"], .k7-composer__text .k7-chip-ref, .k7-composer__text [data-kind="reference"]').length;
    const drop = (): void => { emit({ phase: 'drop', x: 50, y: 120, attachments: [{ name: 'notes.md', kind: 'file', path: '/work/notes.md' }] }); };
    document.elementFromPoint = () => card.querySelector('.k7-composer__text');
    drop();
    expect([chips(slot), chips(card)]).toEqual([0, 1]);
    document.elementFromPoint = () => null;
    slot.checkVisibility = () => false;
    drop();
    expect([chips(slot), chips(card)]).toEqual([0, 2]);
  });
});

describe('the bot listens while you dictate', () => {
  it('the dock keeps its own orbs, and an orb something else changed meanwhile keeps that', () => {
    const KAI = { id: 'kai', name: 'kai', state: 'idle' as const }, dock = document.createElement('div'), row = document.createElement('div');
    dock.id = 'hx-dock';
    dock.innerHTML = row.innerHTML = orbHtml(KAI, { size: 28, rest: true });
    document.body.append(dock, row);
    const [inDock, inRow] = [dock, row].map((h) => h.querySelector('orb-avatar') as Element) as [Element, Element], was = inDock.getAttribute('reaction');
    mount();
    const mic = slot.querySelector('[data-mic]') as HTMLElement;
    mic.click();
    expect([inDock.getAttribute('reaction'), inRow.getAttribute('reaction')]).toEqual([was, 'listening']);
    inRow.setAttribute('reaction', 'working');
    mic.click();
    expect(inRow.getAttribute('reaction')).toBe('working');
  });
  it('its orbs on the page listen while the mic is on and go back to what they were: one at rest to its pose, one in a state to that state', () => {
    const KAI = { id: 'kai', name: 'kai', state: 'idle' as const };
    const row = document.createElement('div');
    row.innerHTML = orbHtml(KAI, { size: 28, rest: true }) + orbHtml({ ...KAI, state: 'working' as const }, { size: 20 }) + orbHtml({ id: 'nina', name: 'nina', state: 'idle' as const }, { size: 28, rest: true });
    document.body.append(row);
    const [rest, working, nina] = [...row.querySelectorAll('orb-avatar')] as unknown as [Element, Element, Element];
    const before = [rest.getAttribute('reaction'), working.getAttribute('reaction'), nina.getAttribute('reaction')];
    mount();
    const mic = slot.querySelector('[data-mic]') as HTMLElement;
    mic.click();
    expect([rest.getAttribute('reaction'), working.getAttribute('reaction'), nina.getAttribute('reaction')]).toEqual(['listening', 'listening', before[2]]);
    expect(rest.getAttribute('idle-motion')).not.toBe('off');
    mic.click();
    expect([rest.getAttribute('reaction'), working.getAttribute('reaction')]).toEqual(before.slice(0, 2));
    expect(rest.getAttribute('idle-motion')).toBe('off');
  });
});
