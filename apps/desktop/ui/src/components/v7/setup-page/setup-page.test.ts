// @vitest-environment jsdom
/* SetupPage: its tests at the kit's two unit levels (docs/kit/TERMS.md). Story: its props drawn as markup and states. It has no
   behaviour of its own (its buttons are the kit's Buttons; the screen listens for their presses). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { kit } from '../index';
import { contract } from './setup-page';
import { wire } from '../wire';

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
beforeEach(() => { document.body.replaceChildren(); });

describe('story: SetupPage', () => {
  it('draws the component its contract names (data-kit="SetupPage")', () => {
    const el = put(kit.setupPage({ title: 'Hi, I’m boopis' }));
    expect(el.matches('[data-kit~="SetupPage"]')).toBe(true);
    expect(contract.name).toBe('SetupPage');
  });
  it('names its region by its heading and draws the mark where it is asked', () => {
    const el = put(kit.setupPage({ title: 'Hi, I’m boopis', lede: 'A minute of setup.', mark: 'hero' }));
    expect(el.getAttribute('aria-labelledby')).toBe('k7-setup-title');
    expect(el.querySelector('#k7-setup-title')?.textContent).toBe('Hi, I’m boopis');
    expect(el.querySelector('.k7-setup__hero boopis-logo')).toBeTruthy();
    expect(el.querySelector('.k7-setup__mark')).toBeNull();
    expect(put(kit.setupPage({ title: 'x', mark: 'none' })).querySelector('boopis-logo')).toBeNull();
  });
  it('stacks its actions in order, the primary first, each with its value; busy is the Button\'s spinner and says so, and stays focusable', () => {
    const el = put(kit.setupPage({ title: 'x', actions: [{ label: 'Use Claude', primary: true, value: 'use', busy: true }, { label: 'Add another', value: 'more' }] }));
    const b = [...el.querySelectorAll<HTMLButtonElement>('.k7-setup__acts [data-kit~="Button"]')];
    expect(b.map((x) => x.dataset['setup'])).toEqual(['use', 'more']);
    expect(b[0]?.getAttribute('aria-busy')).toBe('true');
    expect(b[0]?.hasAttribute('data-busy')).toBe(true);
    expect(b[0]?.getAttribute('aria-disabled')).toBe('true');
    expect(b[0]?.disabled).toBe(false);
    expect(b[1]?.hasAttribute('data-busy')).toBe(false);
  });
  it('a disabled action is natively disabled and not busy', () => {
    const b = put(kit.setupPage({ title: 'x', actions: [{ label: 'Use Claude', primary: true, value: 'use', disabled: true }] })).querySelector<HTMLButtonElement>('[data-setup="use"]');
    expect(b?.disabled).toBe(true);
    expect(b?.hasAttribute('data-busy')).toBe(false);
  });
  it('an alert stands after the actions, out of the flow above them: it is not between the lede and the body (QA G4)', () => {
    const el = put(kit.setupPage({ title: 'x', lede: 'y', bodyHTML: '<p>card</p>', actions: [{ label: 'Go', value: 'go' }], error: 'The provider did not accept that key.' }));
    const kids = [...el.children].map((c) => c.className.split(' ')[0]);
    expect(kids.indexOf('k7-setup__alert')).toBe(kids.indexOf('k7-setup__acts') + 1);
    expect(el.querySelector('.k7-setup__notice')).toBeNull();
    const line = el.querySelector('.k7-setup__alert');
    expect(line?.tagName, 'plain text, not a Notice').toBe('P');
    expect(line?.getAttribute('role'), 'a live region').toBe('alert');
    expect(line?.children.length, 'no icon, no box').toBe(0);
    expect(put(kit.setupPage({ title: 'x' })).querySelector('.k7-setup__alert')).toBeNull();
  });
  it('a body that scrolls in its place is the kit\'s scroller, so a scrolled list fades at its cut edges instead of ending flat (QA W2-02)', () => {
    const body = (o: Parameters<typeof kit.setupPage>[0]): Element | null => put(kit.setupPage(o)).querySelector('.k7-setup__body');
    expect(body({ title: 'x', bodyHTML: '<p>list</p>' })?.classList.contains('ui-scroll')).toBe(true);
    expect(body({ title: 'x', bodyHTML: '<p>tiles</p>', flow: true })?.classList.contains('ui-scroll'), 'a flow page scrolls as a whole').toBe(false);
    expect(body({ title: 'x', bodyHTML: '<p>composer</p>', scene: true })?.classList.contains('ui-scroll'), 'a scene has its own height').toBe(false);
  });
  it('a status takes the actions\' place (board O-P01b): its words a live region with the figure beside them, its bar a Progress named by them; the mark works beside it', () => {
    const el = put(kit.setupPage({ title: 'x', actions: [{ label: 'Go', value: 'go' }], status: { text: 'Getting boopis ready', progress: { read: 62, total: 100 }, caption: '62%' } }));
    expect(el.querySelector('[role="status"]')?.textContent).toBe('Getting boopis ready');
    const bar = el.querySelector('[role="progressbar"]');
    expect(bar?.getAttribute('aria-valuenow')).toBe('62');
    expect(document.getElementById(bar?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Getting boopis ready');
    expect(el.querySelector('.k7-setup__line .k7-setup__figure')?.textContent, 'the figure beside the words, not under the bar').toBe('62%');
    expect(el.querySelector('.k7-progress__caption')).toBeNull();
    expect(el.hasAttribute('data-working')).toBe(true);
    expect(el.querySelector('[data-setup="go"]')).toBeNull();
    const unknown = put(kit.setupPage({ title: 'x', status: { text: 'Getting boopis ready', progress: null } }));
    expect(unknown.querySelector('.k7-progress'), 'nothing known yet: the words only, no bar running').toBeNull();
    expect(unknown.querySelector('.k7-setup__figure'), 'and no figure').toBeNull();
    const working = put(kit.setupPage({ title: 'x', status: { text: 'Starting boopis’s engine', working: true } }));
    const line = working.querySelector('#k7-setup-working');
    expect([line?.getAttribute('data-kit'), line?.getAttribute('data-kind'), line?.hasAttribute('data-working'), line?.textContent], 'nothing measures: the words work, as a system StatusLine').toEqual(['StatusLine', 'system', true, 'Starting boopis’s engine']);
    expect(working.querySelector('.k7-progress'), 'and still no bar').toBeNull();
    expect(put(kit.setupPage({ title: 'x', status: { text: 'Checking' } })).querySelector('.k7-progress'), 'no progress given: no bar').toBeNull();
  });
  it('a detail stands on its own quiet line under the lede, and nowhere when there is none', () => {
    const el = put(kit.setupPage({ title: 'x', lede: 'Free some disk space, then try again.', detail: 'Needs about 402 MB, 120 MB free' }));
    expect(el.querySelector('.k7-setup__lede + .k7-setup__detail')?.textContent).toBe('Needs about 402 MB, 120 MB free');
    expect(put(kit.setupPage({ title: 'x', lede: 'y' })).querySelector('.k7-setup__detail')).toBeNull();
  });
  it('the mark is alive: it follows the pointer and turns happy at the actions', () => {
    const el = put(kit.setupPage({ title: 'x', mark: 'hero', actions: [{ label: 'Go', value: 'go' }] }));
    const logo = el.querySelector('boopis-logo') as HTMLElement & { follow?: unknown };
    const said: [string, boolean][] = [];
    logo.follow = (s: string, on: boolean) => { said.push([s, on]); };
    wire(el);
    expect(logo.hasAttribute('look')).toBe(true);
    const acts = el.querySelector('.k7-setup__acts') as HTMLElement;
    acts.dispatchEvent(new Event('pointerenter')); acts.dispatchEvent(new Event('pointerleave'));
    expect(said).toEqual([['happy', true], ['happy', false]]);
  });
  it('a wait wears the working (grid) eyes in place of the pointer\'s follow; a signing-in step looks up and aside (thinking), also without the follow', () => {
    const wait = put(kit.setupPage({ title: 'x', mark: 'hero', status: { text: 'Getting boopis ready', progress: null } }));
    wire(wait);
    expect(wait.querySelector('boopis-logo')?.getAttribute('state')).toBe('compute');
    expect(wait.querySelector('boopis-logo')?.hasAttribute('look'), 'no pointer follow in a wait').toBe(false);
    const signing = put(kit.setupPage({ title: 'x', markState: 'thinking', actions: [{ label: 'Cancel', value: 'cancel' }] }));
    wire(signing);
    expect(signing.querySelector('boopis-logo')?.getAttribute('state')).toBe('thinking');
    expect(signing.querySelector('boopis-logo')?.hasAttribute('look')).toBe(false);
    expect(signing.querySelector('.k7-progress'), 'a sign-in wait is words only, no bar').toBeNull();
    const logo = signing.querySelector('boopis-logo') as HTMLElement & { follow?: unknown };
    const said: unknown[] = [];
    logo.follow = (...a: unknown[]) => { said.push(a); };
    signing.querySelector('.k7-setup__acts')?.dispatchEvent(new Event('focusin'));
    expect(said, 'the focus on its button does not turn the thinking mark happy').toEqual([]);
    const rest = put(kit.setupPage({ title: 'x', mark: 'hero', actions: [{ label: 'Go', value: 'go' }] }));
    wire(rest);
    expect(rest.querySelector('boopis-logo')?.hasAttribute('look'), 'the follow is back once the wait is over').toBe(true);
  });
  it('the way out and the window glyphs, with the app\'s handles; none on a tiling desktop', () => {
    const el = put(kit.setupPage({ title: 'x', skip: { label: 'Skip setup', value: 'skip' }, windowParts: { close: { 'data-win': 'close' } } }));
    expect(el.querySelector('.k7-setup__skip [data-setup="skip"]')?.textContent).toContain('Skip setup');
    expect(el.querySelector('.k7-setup__wc [data-win="close"]')).toBeTruthy();
    expect(put(kit.setupPage({ title: 'x', windowControls: false })).querySelector('.k7-setup__wc')).toBeNull();
  });
});

describe('scene: SetupPage', () => {
  it('entering as hello draws the mark with its eyes shut and opens them when the mark has arrived', () => {
    const el = put(kit.setupPage({ title: 'Hi, I’m boopis', mark: 'hero', enter: 'hello' }));
    expect(el.dataset['enter']).toBe('hello');
    const logo = el.querySelector('boopis-logo') as HTMLElement & { morph?: (s?: string) => unknown };
    expect(logo.getAttribute('state')).toBe('sleeping');
    const morphs: (string | undefined)[] = [];
    logo.morph = (s?: string) => { morphs.push(s); return logo; };
    wire(el);
    const box = el.querySelector('[data-kit-part~="SetupMark"]')!;
    box.dispatchEvent(new Event('animationend', { bubbles: true }));
    expect(morphs).toEqual(['idle']);
    expect(logo.hasAttribute('state')).toBe(false);
  });
  it('a hello that opens straight into the engine wait opens its eyes into the working ones', () => {
    const el = put(kit.setupPage({ title: 'Hi, I’m boopis', mark: 'hero', enter: 'hello', status: { text: 'Getting boopis ready', progress: null } }));
    const logo = el.querySelector('boopis-logo') as HTMLElement & { morph?: (s?: string) => unknown };
    const morphs: (string | undefined)[] = [];
    logo.morph = (s?: string) => { morphs.push(s); return logo; };
    wire(el);
    el.querySelector('[data-kit-part~="SetupMark"]')?.dispatchEvent(new Event('animationend', { bubbles: true }));
    expect(morphs).toEqual(['compute']);
    expect(logo.hasAttribute('look')).toBe(false);
  });
  it('a later step rises with its eyes open; no enter draws it at once', () => {
    const step = put(kit.setupPage({ title: 'A model', enter: 'step' }));
    expect(step.dataset['enter']).toBe('step');
    expect(step.querySelector('boopis-logo')?.hasAttribute('state')).toBe(false);
    expect(put(kit.setupPage({ title: 'A model' })).hasAttribute('data-enter')).toBe(false);
  });
});

describe('story: SetupPage, a short window', () => {
  const css = readFileSync(join(process.cwd(), 'src/components/v7/setup-page/setup-page.css'), 'utf8');
  const media = (q: string): string => css.slice(css.indexOf('@media (' + q)).split(/\n\}\n/)[0] ?? '';
  it('the body keeps its height under the actions: the page scrolls, the body never shrinks into a scroll box of its own', () => {
    expect(media('max-height: 760px), (max-width: 639px)')).toContain('.k7-setup:not([data-scene]) .k7-setup__body { flex-shrink: 0; }');
  });
  it('a flow page holds with no scroll at 960 x 640: the way out stays at the foot, the actions sit side by side', () => {
    expect(media('max-height: 900px) and (min-width: 640px)')).toContain('.k7-setup[data-flow] { padding-bottom: var(--sp-4); }');
    expect(media('max-height: 760px) and (min-width: 640px)')).toMatch(/\.k7-setup\[data-flow\] \.k7-setup__acts \{[^}]*grid-auto-flow: column; grid-auto-columns: 1fr/);
    expect(css).toContain('@media (max-width: 639px) { .k7-setup[data-flow] .k7-setup__skip { position: static; } }');
  });
});
