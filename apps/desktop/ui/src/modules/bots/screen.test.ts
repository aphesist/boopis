// @vitest-environment jsdom
/* A bot's screen in the pane and the full view: drawn only for a bot in a container where the host has a screen; the thumb shows the
   state and the last picture; the full view mounts the screen itself and Escape leaves it. */
import { beforeEach, describe, expect, it } from 'vitest';
import { setProvider } from '../../data';
import type { Bot, BotPlace, PlacesSource, ScreenSession, ScreenShows, ScreenSource } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { store } from '../../data/store';
import { computerRows, frameHTML, openScreenView, startScreen, trackScreen } from './screen';

const iris = { id: 'iris', name: 'iris', shape: 'orb', color: 'blue' } as unknown as Bot;
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });
const at = (place: string): BotPlace => ({ default: 'container', runtime: 'Docker', place, usesDefault: true, project: null });

function mount(place: string, shows: ScreenShows = 'live', picture: string | null = 'data:image/jpeg;base64,AAAA') {
  const log = { started: 0, opened: 0, released: 0, mounted: 0, unmounted: 0, taken: 0, back: 0 };
  const state = store<ScreenShows>(shows), control = store(false);
  let refuse: string | null = null;
  const session: ScreenSession = { shows: state, control, takeOver: () => { log.taken++; return refuse ? Promise.reject(new Error(refuse)) : Promise.resolve(); }, handBack: () => { log.back++; return Promise.resolve(); }, snapshot: () => picture, mount: () => { log.mounted++; }, unmount: () => { log.unmounted++; }, release: () => { log.released++; } };
  const screen: ScreenSource = { open: () => { log.opened++; return session; }, start: () => { log.started++; return Promise.resolve(); } };
  const places = { list: store([]), botState: () => Promise.resolve(at(place)) } as unknown as PlacesSource;
  setProvider({ ...createMockProvider({ simulate: false }), places, screen });
  return { log, state, control, refuse: (why: string | null) => { refuse = why; } };
}
beforeEach(() => { document.body.replaceChildren(); trackScreen(null, () => undefined); });

describe('a bot\'s screen in the pane', () => {
  it('is not drawn for a bot that does not work in a container', async () => {
    const { log } = mount('here');
    trackScreen(iris, () => undefined);
    await tick();
    trackScreen(iris, () => undefined);
    expect(computerRows(iris)).toBe('');
    expect(log.opened).toBe(0);
  });
  it('is not drawn where the host has no screen', () => {
    setProvider(createMockProvider({ simulate: false }));
    trackScreen(iris, () => undefined);
    expect(computerRows(iris)).toBe('');
  });
  it('watches a bot in a container while its pane is open, and lets go when the pane moves on', async () => {
    const { log } = mount('container');
    let drawn = 0;
    trackScreen(iris, () => { drawn++; });
    await tick();
    trackScreen(iris, () => { drawn++; });
    expect(log.opened).toBe(1);
    expect(drawn).toBeGreaterThan(0);
    const rows = computerRows(iris);
    expect(rows).toContain('Computer');
    expect(rows).toContain('This computer');
    expect(rows).toContain('data-screen="iris"');
    trackScreen(null, () => undefined);
    expect(log.released).toBe(1);
    expect(computerRows(iris)).toBe('');
  });
  it('says what the screen is: starting, asleep, off, or the picture while it is live', async () => {
    const { state } = mount('container', 'connecting', null);
    trackScreen(iris, () => undefined);
    await tick();
    trackScreen(iris, () => undefined);
    expect(computerRows(iris)).toContain('Starting');
    expect(frameHTML(iris, 'thumb')).toContain('data-shows="connecting"');
    state.set('asleep');
    expect(computerRows(iris)).toContain('Asleep');
    expect(frameHTML(iris, 'card')).toContain('data-shows="asleep"');
    state.set('off');
    expect(computerRows(iris)).toContain('Off');
  });
});

describe('a screen that is not started yet', () => {
  it('says so in the pane with a button, and starts nothing by itself', async () => {
    const { log, state } = mount('container', 'idle', null);
    trackScreen(iris, () => undefined);
    await tick();
    trackScreen(iris, () => undefined);
    const rows = computerRows(iris);
    expect(rows).toContain('No screen yet');
    expect(rows).toContain('data-screen-start="iris"');
    expect(rows).not.toContain('data-screen="iris"');
    expect(log.started).toBe(0);
    expect(frameHTML(iris, 'card')).toContain('data-shows="off"');
    startScreen(iris);
    expect(log.started).toBe(1);
    expect(computerRows(iris)).toContain('Starting');
    expect(computerRows(iris)).not.toContain('data-screen-start');
    state.set('connecting');
  });
  it('shows "Start it" in the full view only while there is no screen', () => {
    const { log, state } = mount('container', 'idle', null);
    const room = document.createElement('div');
    document.body.append(room);
    openScreenView(iris, room);
    const button = room.querySelector<HTMLElement>('[data-screen-start]') as HTMLElement;
    expect(button.closest('[hidden]')).toBeNull();
    button.click();
    expect(log.started).toBe(1);
    state.set('connecting');
    expect(button.closest('[hidden]')).not.toBeNull();
  });
});

describe('a bot\'s screen in the full view', () => {
  it('mounts the screen itself when it is live, and Escape leaves it and lets the screen go', () => {
    const { log } = mount('container', 'live');
    const room = document.createElement('div');
    document.body.append(room);
    openScreenView(iris, room);
    const layer = room.querySelector<HTMLElement>('[data-screen-view]');
    expect(layer).not.toBeNull();
    expect(layer?.querySelector('[data-shows="live"]')).not.toBeNull();
    expect(layer?.querySelector('.k7-screen__face')).toBeNull();
    expect(log.mounted).toBe(1);
    layer?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(room.querySelector('[data-screen-view]')).toBeNull();
    expect(log.released).toBe(1);
  });
  it('shows the Orbit while connecting and follows the screen when it goes live', () => {
    const { log, state } = mount('container', 'connecting');
    const room = document.createElement('div');
    document.body.append(room);
    const close = openScreenView(iris, room);
    expect(room.querySelector('[data-shows="connecting"]')).not.toBeNull();
    expect(log.mounted).toBe(0);
    state.set('live');
    expect(room.querySelector('[data-shows="live"]')).not.toBeNull();
    expect(log.mounted).toBe(1);
    close();
    close();
    expect(log.released).toBe(1);
  });
  it('offers to take control only while the screen is live, and a press asks the host; the host\'s word is what changes the view', async () => {
    const { log, state, control } = mount('container', 'live');
    const room = document.createElement('div');
    document.body.append(room);
    openScreenView(iris, room);
    expect(room.textContent).toContain('Take control');
    const take = [...room.querySelectorAll<HTMLElement>('[role="radio"], [data-value="take"]')].find((e) => e.dataset['value'] === 'take') as HTMLElement;
    take.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await tick();
    expect(log.taken).toBe(1);
    expect(room.textContent).not.toContain('You\'re in control');
    control.set(true);
    expect(room.textContent).toContain('You\'re in control · iris is paused and won\'t see what you type');
    expect(room.textContent).not.toContain('Take control');
    state.set('connecting');
    state.set('live');
    expect(room.textContent).toContain('You\'re in control');
    control.set(false);
    expect(room.textContent).toContain('Take control');
    state.set('off');
    expect(room.textContent).not.toContain('Take control');
  });
  it('says "I\'m done" to the host, keeps Escape for the bot\'s screen while in control, and says why a refusal came', async () => {
    const { log, control, refuse } = mount('container', 'live');
    const room = document.createElement('div');
    document.body.append(room);
    openScreenView(iris, room);
    control.set(true);
    const layer = room.querySelector<HTMLElement>('[data-screen-view]') as HTMLElement;
    layer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(room.querySelector('[data-screen-view]')).not.toBeNull();
    expect(log.released).toBe(0);
    (room.querySelector('[data-value="done"]') as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await tick();
    expect(log.back).toBe(1);
    control.set(false);
    refuse('iris could not be paused, so the screen was not given to you');
    (room.querySelector('[data-value="take"]') as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await tick();
    expect(document.body.textContent).toContain('iris could not be paused');
  });
  it('has no input handler of its own: a press on the frame goes nowhere', () => {
    mount('container', 'live');
    const room = document.createElement('div');
    document.body.append(room);
    openScreenView(iris, room);
    const frame = room.querySelector<HTMLElement>('.k7-screen') as HTMLElement;
    for (const type of ['pointerdown', 'mousedown', 'click', 'keydown']) expect(frame.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }))).toBe(true);
    expect(room.querySelector('[data-screen-view]')).not.toBeNull();
  });
});
