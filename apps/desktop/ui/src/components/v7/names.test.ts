import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { on } from '../../core/bus';
import { kit, stack } from '@boopis/ui';

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('a control\'s words read as words, and its name holds them in order (WCAG 2.5.3)', () => {
  it('a Row keeps a break between its label and its value, and a Row that acts is named by both', () => {
    const r = put(kit.card({ rows: [{ label: 'Model', value: 'Opus', action: 'opens the model menu' }] })).querySelector('[data-kit-part~="Row"]') as HTMLElement;
    expect(r.textContent).toMatch(/Model\s+Opus/);
    expect(r.getAttribute('aria-label')).toMatch(/^Model\b.*\bOpus\b.*opens the model menu/);
    const sub = put(kit.card({ rows: [{ label: 'Nightly', sub: 'at 02:00', action: 'opens the routine' }] })).querySelector('[data-kit-part~="Row"]');
    expect(sub?.getAttribute('aria-label')).toMatch(/^Nightly\b.*at 02:00.*opens the routine/);
  });
  it('a FileCard keeps a break between the file\'s name and what it holds', () => {
    expect(put(kit.fileCard({ name: 'report.md', meta: '12 KB' })).textContent).toMatch(/report\.md\s+12 KB/);
  });
  it('a ListRow keeps a break between its parts, in every kind', () => {
    const words = (o: Parameters<typeof kit.listRow>[0]): string | null => put(kit.listRow(o)).textContent;
    expect(words({ title: 'Fix the dock', branch: 'w1', time: '2 m' })).toMatch(/dock\s+w1\s+2 m/);
    expect(words({ variant: 'compact', title: 'Fix the dock', sub: 'boopis', needs: true })).toMatch(/dock\s+boopis\s+\S/);
    expect(words({ variant: 'item', title: 'GitHub', sub: 'Issues and pull requests', markText: '', action: 'Add' })).toMatch(/GitHub\s+Issues and pull requests\s+Add/);
  });
  it('Settings\' nav rows keep their names when a narrow window hides their words', () => {
    const nav = put(kit.dialog({ variant: 'large', title: 'Settings', body: '', nav: [{ label: 'General', icon: 'gear', value: 'general' }] })).querySelector('[data-page="general"]');
    expect(nav?.getAttribute('aria-label')).toBe('General');
  });
  it('the search hint, whose word its CSS draws, is named by that word and its keys', () => {
    const b = put(kit.windowChrome({ title: 'kai' })).querySelector('[data-word]') as HTMLElement;
    const keys = [...b.querySelectorAll('[data-kit~="Kbd"]')].map((k) => k.textContent).join(' ');
    expect(keys).not.toBe('');
    expect(b.getAttribute('aria-label')).toBe(b.dataset['word'] + ' ' + keys);
  });
});

describe('what stands for something else is drawn, not written', () => {
  it('a stack\'s and a rail room\'s "+N" is no text of its own: the name says every member', () => {
    const team = ['kai', 'nina', 'moss', 'iris', 'hex'].map((n) => ({ id: n, name: n }));
    const count = (e: Element): number => e.querySelectorAll('orb-avatar').length + Number(/\d+/.exec(e.querySelector('[data-more]')?.getAttribute('data-more') ?? '')?.[0] ?? NaN);
    const st = put(kit.avatar({ variant: 'stack', members: team, max: 3 }));
    expect([st.textContent, count(st)]).toEqual(['', 5]);
    const room = put(kit.rail({ bots: [], groups: [{ name: 'crew', members: team, extra: 1 }] })).querySelector('button:has([data-more])') as HTMLElement;
    expect([room.textContent, count(room)]).toEqual(['', 6]);
    for (const who of ['crew', ...team.map((m) => m.name)]) expect(room.getAttribute('aria-label')).toContain(who);
  });
  it('a stack whose names are folded into "+N" is a Tab stop where it stands alone, so the keyboard reaches them; one that shows all is none', () => {
    const at = (n: number): HTMLElement => { const d = put(document.createElement('div')); d.innerHTML = stack({ members: ['kai', 'nina', 'moss', 'iris'].slice(0, n).map((x) => ({ id: x, name: x })), size: 20, max: 3, focusable: true }); return d.firstElementChild as HTMLElement; };
    expect([at(4).tabIndex, at(3).tabIndex]).toEqual([0, -1]);
    expect(at(4).getAttribute('aria-label')).toMatch(/kai.*nina.*moss.*iris/);
  });
  it('a rail room draws three orbs at most, on either rail, and counts the members past them in its "+N" (docs/UI-COMPONENTS.md, row 40)', () => {
    const drawn = (size: 'a' | 'b', n: number): [number, string | null] => {
      const r = put(kit.rail({ size, bots: [], groups: [{ name: 'crew', members: ['kai', 'nina', 'moss', 'iris', 'hex'].slice(0, n).map((x) => ({ id: x, name: x })) }] }));
      return [r.querySelectorAll('orb-avatar').length, r.querySelector('[data-more]')?.getAttribute('data-more') ?? null];
    };
    for (const size of ['a', 'b'] as const) expect([2, 3, 4, 5].map((n) => drawn(size, n))).toEqual([[2, null], [3, null], [3, '+1'], [3, '+2']]);
  });
  it('members a stack cannot draw still count, so a room never reads as fewer than it has', () => {
    const st = put(kit.avatar({ variant: 'stack', members: ['kai', 'nina', 'moss'].map((n) => ({ id: n, name: n })), max: 3, extra: 2 }));
    expect(st.querySelectorAll('orb-avatar').length + Number(/\d+/.exec(st.querySelector('[data-more]')?.getAttribute('data-more') ?? '')?.[0])).toBe(5);
    expect(st.querySelectorAll('orb-avatar, [data-more]').length, 'in the places it has').toBe(3);
  });
});

describe('a bot\'s orb and its state', () => {
  it('the title pill\'s orb idles whatever its bot does: the rail, the thread and the status line say the state', () => {
    const orb = (bot: { id: string; name: string; state: string }): string | null | undefined => put(kit.titlePill({ title: 'kai', bot })).querySelector('orb-avatar')?.getAttribute('reaction');
    expect(orb({ id: 'kai', name: 'kai', state: 'sleeping' })).toBe(orb({ id: 'kai', name: 'kai', state: 'idle' }));
  });
  it('a status line that waits keeps its bot\'s own face, still; one that works is alive', () => {
    const orb = (working: boolean): (string | null | undefined)[] => { const o = put(kit.statusLine({ kind: 'bot', phrase: 'x', bot: { id: 'nina', name: 'nina', state: 'needs' }, working })).querySelector('orb-avatar'); return [o?.getAttribute('reaction'), o?.hasAttribute('static') ? 'still' : 'live']; };
    const [face, still] = orb(false);
    expect(still).toBe('still'); expect(orb(true)[1]).toBe('live');
    expect(face, 'not the face of a bot at rest').not.toBe(put(kit.avatar({ bot: { id: 'nina', name: 'nina' }, state: 'idle' })).querySelector('orb-avatar')?.getAttribute('reaction'));
  });
  it('the dock\'s row and a head that folds: one Tab stop, and a head that names the part it opens', () => {
    const d = put(kit.dock({ bots: ['kai', 'nina', 'moss'].map((id) => ({ id, name: id })) }));
    expect([...d.querySelectorAll<HTMLElement>('button[data-bot]')].map((b) => b.tabIndex)).toEqual([0, -1, -1]);
    const z = put(kit.card({ variant: 'danger', rows: [{ label: 'Delete' }] }));
    expect(document.getElementById(z.querySelector('button')?.getAttribute('aria-controls') ?? '')?.textContent).toContain('Delete');
  });
  it('is told when a theme is put on: an orb keeps the colours it resolved until it hears', () => {
    const heard = vi.fn(), off = on('hx:theme', heard);
    kit.applyTheme(put(document.createElement('div')), { theme: 'light' });
    off();
    expect(heard).toHaveBeenCalled();
  });
  it('the first run\'s mark turns happy for the keyboard\'s focus, not for the focus a page puts on its button', () => {
    const page = put(kit.setupPage({ title: 'x', mark: 'hero', actions: [{ label: 'Go', value: 'go' }] }));
    const logo = page.querySelector('boopis-logo') as HTMLElement & { follow?: unknown }, acts = page.querySelector('[data-kit-part~="SetupActions"]') as HTMLElement;
    const said: unknown[] = []; logo.follow = (...a: unknown[]) => { said.push(a); };
    acts.dispatchEvent(new Event('focusin')); expect(said).toEqual([]);
    acts.querySelector('button')?.focus(); expect(said).toEqual([['happy', true]]);
  });
  it('an orb at rest wakes under the pointer and settles when it leaves; one in a state keeps it', () => {
    const at = (state: string): HTMLElement => put(kit.avatar({ bot: { id: 'kai', name: 'kai' }, rest: true, state })).querySelector('[data-orb-rest]') as HTMLElement;
    const seen = (w: HTMLElement): (string | null | undefined)[] => ['pointerenter', 'pointerleave'].map((t) => { w.dispatchEvent(new PointerEvent(t, { pointerType: 'mouse' })); return w.querySelector('orb-avatar')?.getAttribute('reaction'); });
    const resting = at('idle'), rest = resting.querySelector('orb-avatar')?.getAttribute('reaction'), [awake, after] = seen(resting);
    expect(awake).not.toBe(rest); expect(after).toBe(rest);
    const asleep = at('sleeping'), was = asleep.querySelector('orb-avatar')?.getAttribute('reaction');
    expect(seen(asleep)).toEqual([was, was]);
  });
});

describe('small promises of the parts', () => {
  it('a turn\'s hover actions are no Tab stops: the arrows and the turn\'s own menu reach them', () => {
    const bar = put(kit.hoverBar({ label: 'Actions', actions: [{ value: 'copy', icon: 'copy', label: 'Copy' }, { value: 'more', icon: 'more', label: 'More', menu: true }] }));
    expect([...bar.querySelectorAll('button')].map((b) => b.tabIndex)).toEqual([-1, -1]);
  });
  it('a turn\'s own menu holds the bar\'s direct actions, not the one that opens a menu of its own', () => {
    const bar = put(kit.hoverBar({ label: 'Actions', actions: [{ value: 'copy', icon: 'copy', label: 'Copy' }, { value: 'more', icon: 'more', label: 'More', menu: true }] }));
    expect(kit.hoverActions(bar).map((a) => a.value)).toEqual(['copy']);
  });
  it('a bar already beside a bubble is left where it is', () => {
    const box = put(document.createElement('div')), b = kit.bubble({ kind: 'agent', text: 'one' });
    box.append(b);
    const bar = kit.hoverBar({ label: 'Actions', actions: [] });
    kit.hoverBeside(bar, b);
    const row = bar.parentElement;
    kit.hoverBeside(bar, b);
    expect(bar.parentElement).toBe(row);
  });
  it('a menu with a foot is a group of the menu and its foot: the foot\'s controls are no menu items', () => {
    const m = put(kit.menu({ label: 'Who answers', entries: [{ label: 'opus' }], foot: kit.html.button({ label: 'Ask' }) }));
    expect(m.getAttribute('role')).toBe('group');
    expect(m.querySelector('[role="menu"]')?.querySelector('[data-kit~="Button"]')).toBeNull();
    expect(put(kit.menu({ label: 'x', entries: [{ label: 'a' }] })).getAttribute('role')).toBe('menu');
  });
  it('a mod band\'s fold that a listener cancels leaves its row as it was', () => {
    const q = put(kit.queue({ variant: 'mod', mods: [{ name: 'pomodoro', html: 'x' }] })), fold = q.querySelector('[data-queue="fold"]') as HTMLElement;
    q.addEventListener('ui:fold', (e) => { e.preventDefault(); }, { once: true });
    fold.click(); expect(fold.getAttribute('aria-expanded')).toBe('false');
    fold.click(); expect(fold.getAttribute('aria-expanded')).toBe('true');
  });
  it('while a form\'s answer is sent, neither its fields nor its answers take a press', () => {
    const c = put(kit.askCard({ variant: 'form', ask: 'Key?', fields: '<i></i>', answers: [{ label: 'Save', primary: true }], busy: true }));
    expect([...c.querySelectorAll('i, button')].map((x) => x.closest('[inert]') !== null)).toEqual([true, true]);
  });
  it('a multi-line Field is left to an engine that sizes it, and one not in the page is never measured', () => {
    vi.spyOn(CSS, 'supports').mockReturnValue(true);
    expect(kit.field({ id: 'a', kind: 'multiline', label: 'Notes' }).querySelector('textarea')?.hasAttribute('data-grow')).toBe(false);
    vi.spyOn(CSS, 'supports').mockReturnValue(false);
    const t = kit.field({ id: 'b', kind: 'multiline', label: 'Notes' }).querySelector('textarea') as HTMLTextAreaElement;
    kit.fitField(t);
    expect(t.style.height).toBe('');
  });
  it('a contour\'s filters are drawn again when the pixel ratio changes (another screen, the zoom)', () => {
    let changed: (() => void) | undefined;
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: (_t: string, f: () => void) => { changed = f; } }));
    document.head.innerHTML = '<style>svg { --sel-gap: 2px; --sel-w: 1.5px; }</style>';
    document.body.append(kit.selectedMark({ variant: 'contour', face: '<b></b>' }));
    const first = [...document.querySelectorAll('filter')];
    expect(first.length).toBeGreaterThan(0);
    changed?.();
    const now = [...document.querySelectorAll('filter')];
    expect(now.map((f) => f.id)).toEqual(first.map((f) => f.id));
    expect(now.some((f) => first.includes(f))).toBe(false);
    document.head.replaceChildren();
  });
  it('a group of Buttons watches the boxes around its host too: a host as wide as its Buttons never changes when they stack', () => {
    const seen: Element[] = [];
    vi.stubGlobal('ResizeObserver', class { observe(e: Element): void { seen.push(e); } });
    const outer = put(document.createElement('div')), host = document.createElement('div'); outer.append(host);
    host.innerHTML = kit.html.actions({ buttonsHTML: kit.html.button({ label: 'A' }) });
    kit.wire(host);
    expect(seen).toContain(host); expect(seen).toContain(outer);
  });
});

describe('the floating Notice\'s time', () => {
  const showing = (): boolean => kit.notifyText() !== '';
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { kit.notifyReset(); vi.useRealTimers(); });
  it('is longer with an action to take, and stands still under the pointer', () => {
    const lasts = (): number => { let ms = 0; while (showing() && ms < 60_000) { vi.advanceTimersByTime(100); ms += 100; } return ms; };
    kit.notify('Saved'); const plain = lasts();
    kit.notify('Archived', { action: { label: 'Undo' } }); const acts = lasts();
    expect(plain).toBeGreaterThan(500); expect(acts).toBeGreaterThan(plain); expect(acts).toBeLessThan(60_000);
    const layer = kit.notify('Saved');
    layer.dispatchEvent(new Event('pointerenter')); expect(lasts()).toBe(60_000);
    layer.dispatchEvent(new Event('pointerleave')); expect(lasts()).toBeLessThan(60_000);
  });
});

describe('a Notice opened against a control', () => {
  it('that has nothing to do only says so: the focus stays where it was', () => {
    vi.useFakeTimers();
    const b = put(kit.button({ label: 'Mic' })); b.focus();
    kit.openNotice(b, { text: 'No microphone' });
    expect(document.activeElement).toBe(b);
    kit.closeMenu(); vi.runAllTimers();
    const n = kit.openNotice(b, { text: 'No model', action: 'Set up' });
    expect(n?.contains(document.activeElement)).toBe(true);
    kit.closeMenu(); vi.runAllTimers(); vi.useRealTimers();
  });
});
