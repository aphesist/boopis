/* The shell: the title bar, the sidebar (open, rail, closed) and its session list, the command palette, the menus
   (account, attach, model picker, the blank's popover), the app's toast, the details panel and the keyboard sheet. */
import { store } from '../../../data/store';
import type { DataProvider } from '../../../data/provider';
import { boardS20, boardS23 } from '../../board-fixtures';
import { withQueue } from '../../live-bots';
import type { AppCtx, ProviderSpec, State, Story } from '../../types';
import { kit } from '@boopis/ui';
import type { NotifyOpts } from '@boopis/ui';

const MOCK = { url: '/v6/__index.html' };
const st = (tags: State['tags'], setup?: (c: AppCtx) => Promise<void>, provider: ProviderSpec = {}, extra: Partial<State> = {}): State => ({ tags, app: { provider, ...(setup ? { setup } : {}) }, ...extra });
const key = (k: string, init: KeyboardEventInit = {}) => async (c: AppCtx): Promise<void> => { document.body.focus(); await c.key(k, init); await c.wait(450); };
const palette = async (c: AppCtx): Promise<void> => { await key('k', { ctrlKey: true })(c); };
const typeIn = (sel: string, text: string) => async (c: AppCtx): Promise<void> => { const i = c.$(sel) as HTMLInputElement; i.focus(); i.value = text; i.dispatchEvent(new Event('input', { bubbles: true })); await c.wait(300); };

const sidebar: Story = {
  id: 'shell/sidebar', title: 'Sidebar and session list', area: 'shell', kind: 'surface', covers: ['surface:sidebar', 'surface:title-bar'], scope: '#hx-side', mock: MOCK,
  states: {
    open: st(['typical'], undefined, {}, { interact: [{ name: 'collapse to a rail and back', watch: '#hx-app', steps: [{ do: 'call', js: '__lab.hx.setState({ left: "rail" })', ms: 700 }, { do: 'call', js: '__lab.hx.setState({ left: "open" })' }], sample: 800 }] }),
    rail: st(['variant'], async (c) => { c.hx.setState({ left: 'rail' }); await c.wait(500); }),
    'no sessions': st(['empty'], undefined, { sessions: 'none' }),
    '150 sessions, scrolling': st(['many', 'scroll'], undefined, { sessions: 150 }),
    'one session': st(['single'], undefined, { sessions: 1 }),
    'row hover': st(['hover'], undefined, {}, { force: [{ sel: '#hx-list-session li:nth-of-type(2) .ui-row', state: 'hover' }] }),
    'row focus': st(['focus'], undefined, {}, { force: [{ sel: '#hx-list-session li:nth-of-type(2) .ui-row', state: 'focus' }] }),
    'tabs pill hover': st(['hover'], undefined, {}, { force: [{ sel: '#hx-seg .ui-seg__opt:last-of-type', state: 'hover' }] }),
    'tabs pill focus': st(['focus'], undefined, {}, { force: [{ sel: '#hx-seg .ui-seg__opt', state: 'focus' }] }),
    'long names': st(['long'], undefined, { patch: (p) => ({ ...p, sessions: { ...p.sessions, list: store(p.sessions.list.get().map((s) => ({ ...s, title: 'Reconcile the invoices_v2 backfill against the ledger before the quarterly close ' + s.title }))) } }) }, { note: 'the sessions\' titles lengthened in the provider' })
  }
};
const titleBar: Story = {
  id: 'shell/title-bar', title: 'Title bar', area: 'shell', kind: 'surface', covers: ['surface:title-bar'], scope: '.hx-bar', mock: MOCK,
  states: {
    typical: st(['typical']),
    'close only (a tiling window manager)': st(['variant'], async (c) => { c.hx.emit('hx:window-controls', { layout: 'close' }); await c.wait(150); }),
    'all three (a floating desktop)': st(['variant'], async (c) => { c.hx.emit('hx:window-controls', { layout: 'all' }); await c.wait(150); }),
    'close, minimize, zoom (macOS)': st(['variant'], async (c) => { c.hx.emit('hx:window-controls', { layout: 'mac' }); await c.wait(150); }),
    'close only, hover': st(['hover'], async (c) => { c.hx.emit('hx:window-controls', { layout: 'close' }); await c.wait(150); }, {}, { force: [{ sel: '#hx-btn-close', state: 'hover' }] }),
    'command field hover': st(['hover'], undefined, {}, { force: [{ sel: '#hx-btn-search', state: 'hover' }] }),
    'command field focus': st(['focus'], undefined, {}, { force: [{ sel: '#hx-btn-search', state: 'focus' }] }),
    'sidebar button tooltip': st(['tooltip'], async (c) => { const b = c.$('#hx-btn-left'); b.focus(); c.hx.tooltip.show(b); await c.wait(250); }, {}, { overlay: { anchor: '#hx-btn-left', layer: '.k7-tip' } }),
    'a long session title': st(['long'], async (c) => { c.hx.emit('hx:title', { title: 'Reconcile the invoices_v2 backfill against the ledger before the quarterly close and the auditors' }); await c.wait(100); })
  }
};
const pal: Story = {
  id: 'shell/palette', title: 'Command palette', area: 'shell', kind: 'surface', covers: ['surface:palette'], scope: '.hx-palette > .k7-cpal', mock: MOCK,
  states: {
    open: st(['typical', 'open'], palette, {}, { interact: [{ name: 'type, then close', watch: '#hx-app', steps: [{ do: 'press', key: 'p', ms: 200 }, { do: 'press', key: 'r', ms: 300 }, { do: 'press', key: 'Escape' }], sample: 700 }] }),
    'typed query': st(['variant'], async (c) => { await palette(c); await typeIn('#hx-palette-input', 'pro')(c); }),
    'no matches': st(['empty'], async (c) => { await palette(c); await typeIn('#hx-palette-input', 'zzqxv')(c); }),
    'a long query': st(['long'], async (c) => { await palette(c); await typeIn('#hx-palette-input', 'src/billing/integrations/stripe/webhooks/handlers/invoice_payment_succeeded_idempotency_guard')(c); }),
    'many results, scrolling': st(['many', 'scroll'], palette, { sessions: 150 }),
    'field focus (the esc key chip)': st(['focus', 'owner'], palette, {}, { force: [{ sel: '#hx-palette-input', state: 'focus' }] }),
    'row hover': st(['hover'], palette, {}, { force: [{ sel: '#hx-palette-list [data-kit-part="CommandPaletteRow"]:nth-of-type(3)', state: 'hover' }] })
  }
};
const menus: Story = {
  id: 'shell/menus', title: 'Menus in the app', area: 'shell', kind: 'surface', covers: ['surface:menus', 'surface:popover'], mock: MOCK,
  states: {
    'account menu': st(['typical', 'open'], async (c) => { await c.click('#hx-btn-account'); await c.wait(300); }, {}, { overlay: { anchor: '#hx-btn-account', layer: '.k7-menu[data-floating]' } }),
    'attach menu': st(['open', 'owner'], async (c) => { await c.click('#hx-view-session [data-plus]'); await c.wait(300); }, {}, { overlay: { anchor: '#hx-view-session .k7-composer__box', layer: '.k7-menu[data-floating]' } }),
    'model picker': st(['open'], async (c) => { c.$('#hx-view-session [role="textbox"]').focus(); await c.key('m', { altKey: true }); await c.wait(400); }, {}, { overlay: { anchor: '#hx-view-session .k7-composer__box', layer: '.k7-menu[data-floating]' } }),
    /* the field's focus scrolls it under the composer and whether the thread then follows its end races a frame (three runs, three
       scroll positions): the reader is put at the end, so every width keeps it there (L-shell-11) */
    'the blank\'s own words': st(['open'], async (c) => { await c.click('#hx-view-session [data-blank] [data-value="else"]'); await c.wait(300); const sc = c.$('#hx-view-session .ss-scroll'); sc.scrollTop = sc.scrollHeight; await c.wait(300); }),
    'account menu, rail': st(['open', 'variant'], async (c) => { c.hx.setState({ left: 'rail' }); await c.wait(500); await c.click('#hx-btn-account'); await c.wait(300); }, {}, { overlay: { anchor: '#hx-btn-account', layer: '.k7-menu[data-floating]' } }),
    'a menu item hover': st(['hover'], async (c) => { await c.click('#hx-btn-account'); await c.wait(300); }, {}, { force: [{ sel: '.k7-menu[data-floating] [data-kit~="MenuRow"]:nth-of-type(2)', state: 'hover' }], overlay: { anchor: '#hx-btn-account', layer: '.k7-menu[data-floating]' } })
  }
};
/* the floating Notice in the app (conflict 31, step 2a: the v7 spec's "floating (bottom centre)"): just above the open view's composer,
   one at a time, "+N" for those waiting, its action and its dismiss (kit.notify, the one API) */
/* a day, not a minute: on a loaded machine one state's presets and widths took over 60 s, the Notice timed out and the later presets'
   screenshots showed the thread without it (lab visual backlog, L-shell-11) */
const HOLD_MS = 24 * 60 * 60 * 1000;
const over = (lines: readonly [string, NotifyOpts?][]) => async (c: AppCtx): Promise<void> => { kit.notifyReset(); await c.wait(200); for (const [t, o] of lines) kit.notify(t, { ms: HOLD_MS, ...(o ?? {}) }); await c.wait(500); };
const notices: Story = {
  id: 'shell/notice', title: 'Notice in the app', area: 'shell', kind: 'surface', covers: ['surface:notices'], scope: '#hx-app', mock: MOCK,
  states: {
    typical: st(['typical', 'success'], over([['Archived audit log export']])),
    'with an action': st(['variant'], over([['Archived audit log export', { action: { label: 'Undo' } }]])),
    'two more waiting (+2)': st(['many'], over([['Archived audit log export', { action: { label: 'Undo' } }], ['Saved kai'], ['Copied']])),
    'over the Bots tab, above its composer': st(['variant'], async (c) => { await c.key('2', { altKey: true }); await c.wait(600); await over([['Archived nina', { action: { label: 'Undo' } }]])(c); }),
    /* the owner's review of 2a: the Notice sits above the topmost element of the composer stack, never over the held strip's words */
    'over a held message, above the strip': st(['variant', 'owner'], async (c) => { await c.key('2', { altKey: true }); await c.wait(600); await c.click('.bt-group-rows > [data-kit~="ListRow"]'); await c.wait(600); await over([['Archived nina', { action: { label: 'Undo' } }]])(c); }, { fixtures: ['groups'], patch: (p) => withQueue(p, ['and could you add the changelog to the notes?']) }),
    'a mod\'s notice': st(['variant'], over([[' 1 test failing in invoice.test.ts', { title: 'test-runner mod', icon: 'mod' }]])),
    'the dismiss hovered': st(['hover'], over([['Archived audit log export', { action: { label: 'Undo' } }]]), {}, { force: [{ sel: '#hx-notify [data-dismiss]', state: 'hover' }] }),
    long: st(['long'], over([['Archived Reconcile the invoices_v2 backfill against the ledger before the quarterly close and the auditors arrive', { action: { label: 'Undo' } }]]))
  }
};
/* The session's right panel on the kit's Pane (modules/session/details.ts): its details as board S40 draws them and what the lead kept in
   them until Settings holds it (the context's parts with Compact, the cap, Environment, Connectors: derived, no board), and the diff a
   FilesCard opens (board S24's Diff, alone). The board's own state is `boards/sessions` "S40 the session's details"; a mod's pane as a tab
   of this panel is `cards/mod-surfaces` "pane in the details panel". Under 1200 wide the shell lays the pane over the work. */
const openS17 = async (c: AppCtx): Promise<void> => { c.hx.setState({ tab: 'session', left: 'open', right: 'closed' }); await c.wait(300); await c.click('[data-kit~="ListRow"][data-id="s17-dock"]'); await c.wait(600); };
const paneOpen = async (c: AppCtx): Promise<void> => { c.hx.setState({ right: 'open' }); await c.wait(700); (document.activeElement as HTMLElement | null)?.blur(); };
/** a running session that has changed nothing yet */
const unchanged = (p: DataProvider): DataProvider => { const b = boardS20(p); return { ...b, sessions: { ...b.sessions, diff: () => [] } }; };
const details: Story = {
  id: 'shell/details-panel', title: 'The session\'s details and its diff', area: 'composer', kind: 'surface', covers: ['surface:details-panel'], scope: '#hx-right-shell', mock: { url: '/__boards/screen.html?s=s20', note: 'board S40 (session/S40-session-details-*.jpg); the diff is board S24\'s Diff tab (session/S24-panel-diff-*.jpg)' },
  states: {
    'a finished session': st(['typical', 'owner'], async (c) => { await openS17(c); await paneOpen(c); }, { patch: boardS23 }),
    'a running session': st(['variant'], async (c) => { await openS17(c); await paneOpen(c); }, { patch: boardS20 }),
    'everything the session knows (the mock\'s session: environment, connectors, the project\'s switch)': st(['long', 'scroll'], paneOpen),
    'a row hovered, a selector focused': st(['hover', 'focus'], paneOpen, {}, { force: [{ sel: '#hx-right .k7-row[data-action]', state: 'hover' }, { sel: '#hx-right .k7-sel', state: 'focus' }] }),
    'the context open: what fills it, Compact conversation (derived)': st(['open', 'variant'], async (c) => { await paneOpen(c); await c.click('#hx-right [data-pane="context"]'); await c.wait(300); }),
    'changing the cap (derived)': st(['open'], async (c) => { await paneOpen(c); await c.click('#hx-right [data-pane="cap"]'); await c.wait(300); }, {}, { overlay: { anchor: '#hx-right [data-pane="cap"]', layer: '.k7-menu[data-floating]' } }),
    'the overflow open': st(['open'], async (c) => { await paneOpen(c); await c.click('#hx-right [data-pane-more]'); await c.wait(300); }, {}, { overlay: { anchor: '#hx-right [data-pane-more]', layer: '.k7-menu[data-floating]' } }),
    'the diff alone (derived from S24)': st(['variant', 'owner'], async (c) => { await openS17(c); await c.click('.ss-col [data-files]'); await c.wait(700); (document.activeElement as HTMLElement | null)?.blur(); }, { patch: boardS23 }),
    'the diff, every file open': st(['long', 'scroll'], async (c) => { c.hx.emit('hx:open-panel', { panel: 'changes', from: 'lab' }); await c.wait(700); for (const h of document.querySelectorAll<HTMLElement>('#hx-right .k7-diff:not([data-open]) > .k7-diff__head')) h.click(); await c.wait(300); }),
    'no changes: the diff says so': st(['empty'], async (c) => { await openS17(c); c.hx.emit('hx:open-panel', { panel: 'changes', from: 'lab' }); await c.wait(700); }, { patch: unchanged }),
    closed: st(['variant'], async (c) => { c.hx.setState({ right: 'closed' }); await c.wait(400); }, {}, { scope: '#hx-app' })
  }
};
/* the shortcut sheet on the kit's wide Dialog (board 15's frame): its close a ghost 28 circle 10 in from the 14 corner, as boards 14 and 15
   draw it (kit.css .d-close: REPASS rule 7) */
const WIDE_CLOSE = { concentric: 'boards 14 and 15 draw the ghost close 10 in from the 14 corner (kit.css .d-close): REPASS rule 7' };
const keysSheet: Story = {
  id: 'shell/keys-sheet', title: 'Keyboard sheet', area: 'shell', kind: 'surface', covers: ['surface:keys-sheet'], scope: '#hx-keys-sheet', mock: MOCK,
  states: {
    open: st(['typical', 'scroll'], key('/', { ctrlKey: true }), {}, { allow: WIDE_CLOSE }),
    filtered: st(['variant'], async (c) => { await key('/', { ctrlKey: true })(c); await typeIn('#hx-keys-filter', 'dock')(c); }, {}, { allow: WIDE_CLOSE }),
    'no matches': st(['empty'], async (c) => { await key('/', { ctrlKey: true })(c); await typeIn('#hx-keys-filter', 'zzqxv')(c); }, {}, { allow: WIDE_CLOSE })
  }
};

/* The interface size (Settings > Appearance > Size): the whole window at 112% and 125%, which the desktop app asks its web view for.
   The checker lays each state out at 1/zoom of the window's width with the pixel ratio times the zoom, as a page zoom does, so the
   shell, the bots tab and the dock are checked at the widths and sharpness the owner's 2880 x 1800 screen at 1.6 gives them. */
const bots = async (c: AppCtx): Promise<void> => { c.hx.setState({ tab: 'bots' }); await c.wait(500); };
const sizes: Story = {
  id: 'shell/interface-size', title: 'Interface size', area: 'shell', kind: 'surface', covers: ['surface:sidebar'], scope: '#hx-app', mock: MOCK,
  states: {
    'session, larger (112%)': st(['typical', 'size'], undefined, {}, { zoom: 1.12 }),
    'session, largest (125%)': st(['variant', 'size'], undefined, {}, { zoom: 1.25 }),
    'bots, larger (112%)': st(['variant', 'size'], bots, {}, { zoom: 1.12 }),
    'bots, largest (125%)': st(['variant', 'size'], bots, {}, { zoom: 1.25, allow: { 'tokens.spacing': { el: 'dk-row', reason: 'the dock fits its row to the window and writes the gap in JavaScript (`--dock-gap`, `dock/input.ts` gapOf, the dock-fit work, not this branch): in a 1200 px wide window at 125% the page is 960 x 720 and the fit comes out 13 px, which is not a token' } } }),
    'bots with a group, largest (125%)': st(['variant', 'size'], bots, { fixtures: ['groups'] }, { zoom: 1.25, allow: { 'tokens.spacing': { el: 'dk-row', reason: 'the dock fits its row to the window and writes the gap in JavaScript (`--dock-gap`, `dock/input.ts` gapOf, the dock-fit work, not this branch): in a 1200 px wide window at 125% the page is 960 x 720 and the fit comes out 13 px, which is not a token' } } }),
    'rail, largest (125%)': st(['variant', 'size'], async (c) => { await bots(c); c.hx.setState({ left: 'rail' }); await c.wait(500); }, {}, { zoom: 1.25 })
  }
};

export default [sidebar, titleBar, pal, menus, notices, details, keysSheet, sizes];
