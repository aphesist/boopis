import { emit, on, setBeforeEmit } from '../../core/bus';
import { $, $$, isMac } from '../../core/dom';
import { ariaKeys } from '../../core/keys';
import { logger } from '../../core/log';
import { callProvided, registered, viewHasDetails } from '../../core/registry';
import type { SlotName } from '../../core/registry';
import { followScheme, followWindowWidth, prefs, setState, setStateHooks, state, toggle, urlQuery } from '../../core/state';
import { loadLook, TABS } from '../../core/settings';
import type { Tab } from '../../core/types';
import { flushParked, icon, kit, orbsDrawn, popover, squircle } from '@boopis/ui';
import { applyChromePrefs, drawChrome, drawSideFoot, drawSideHead, drawSideLists, fitChrome, selectTab, syncV7Theme } from './chrome';
import { mountSettings } from '../settings';
import { applyLook } from '../../styles/v7-look';
import { data } from '../../data';
import { themeApi } from '../../styles/theme';
import { openKeys, openMenu, openSettings, openStore, wireDialogs } from './dialogs';
import { collectEls, els, sh } from './ctx';
import { reportAttention, seedAttention, setTitleOverride, updateAttentionDots, updateTitle } from './attention';
import { mountNotices } from './notices';
import { newThing, openNewMenu, toggleDockExpand, toggleLightDark, togglePanel } from './actions';
import { wireWindowControls } from './window';
import { wireUiSize } from './ui-size';
import { go, pushHistory } from './history';
import { classifyKey } from './keymap';
import { computeNow, layoutNow, markResized, publishTargets, queueLayout, setDockHeight, setInset, watchReaders } from './layout';
import { closePalette, openPalette, renderPalette, resetActive, runPal } from './palette';
import { cycleRegion, focusRegion, leaderActive, leaderKey, nextAttention, regionOf, rememberFocus, startLeader } from './regions';
import { getLayout } from '../../core/state';
import { probeHiddenStyle, stylesHidden } from '../../core/panes';
import { beforeEvent, mountShown, mountStaged, REVEAL_WAIT_MS, veiled, wireIntent } from './stages';
export { mountRest } from './stages';
squircle.auto('.hx-goto', { mode: 'surface' });

const log = logger('shell');

function setActive_(node: HTMLElement, on0: boolean): void {
  node.classList.toggle('is-active', on0);
  node.inert = !on0;
  if (on0) node.removeAttribute('aria-hidden'); else node.setAttribute('aria-hidden', 'true');
}
// HAZARD: a pane not rendered is styled only as it shows, so what changed meanwhile would transition in view unless settled first.
function land(node: Element | null): void {
  const first = node?.firstElementChild; if (node) flushParked(node);
  if (!node || !first || getComputedStyle(node).contentVisibility !== 'hidden') return;
  if (!squircle.settle(node) && stylesHidden() === true) return;
  node.setAttribute('data-landing', ''); void getComputedStyle(first).color;
  node.removeAttribute('data-landing'); void getComputedStyle(first).color;
}
function applyState(): void {
  const app = sh.app, el = els();
  if (!app) return;
  if (app.dataset['tab'] !== state.tab) for (const p of $$('.hx-view, .hx-list', app)) if ((p.dataset['view'] ?? p.dataset['list']) === state.tab) land(p);
  if (app.dataset['left'] !== state.left) land(state.left === 'rail' ? $('.hx-rail', app) : app.dataset['left'] === 'rail' ? $('.hx-side__inner', app) : null);
  app.dataset['tab'] = state.tab;
  app.dataset['left'] = state.left;
  app.dataset['right'] = state.right;
  app.dataset['dock'] = state.dock;
  if (sh.seg.tabs) selectTab(sh.seg.tabs, state.tab);
  for (const v of $$('.hx-view', app)) setActive_(v, v.dataset['view'] === state.tab);
  for (const l of $$('.hx-list', app)) setActive_(l, l.dataset['list'] === state.tab);
  const newLabel = state.tab === 'bots' ? 'New bot or group' : 'New session';
  el.btnNew.dataset['tip'] = newLabel; el.btnNew.setAttribute('aria-label', newLabel);
  if (state.tab === 'bots') el.btnNew.setAttribute('aria-haspopup', 'menu'); else el.btnNew.removeAttribute('aria-haspopup');
  const open = state.left === 'open';
  el.btnLeft.dataset['tip'] = open ? 'Hide sidebar' : 'Show sidebar';
  el.btnLeft.setAttribute('aria-label', el.btnLeft.dataset['tip']);
  el.btnLeft.setAttribute('aria-expanded', String(open));
  const rail = $('.hx-rail', app);
  rail.setAttribute('aria-hidden', String(state.left !== 'rail'));
  rail.inert = state.left !== 'rail';
  $('.hx-side__inner', app).inert = state.left !== 'open';
  el.side.inert = state.left === 'closed';
  el.rightShell.dataset['right'] = state.right;
  el.rightSlot.dataset['right'] = state.right;
  const ropen = state.right === 'open';
  el.btnRight.hidden = !viewHasDetails(state.tab);
  pillOpens(viewHasDetails(state.tab));
  el.btnRight.dataset['tip'] = state.tab === 'bots' ? (ropen ? 'Hide details' : 'Show details') : ropen ? 'Hide session details' : 'Show session details';
  el.btnRight.setAttribute('aria-label', el.btnRight.dataset['tip']);
  el.btnRight.setAttribute('aria-expanded', String(ropen));
  app.dataset['orbGrow'] = state.orbGrow ? 'on' : 'off';
  app.dataset['dockCentre'] = state.dockCentred ? 'on' : 'off';
  updateTitle();
  updateAttentionDots();
  probeHiddenStyle();
}

function pillOpens(has: boolean): void {
  const pill = els().btnTitle;
  pill.toggleAttribute('data-inert', !has);
  if (has) { pill.setAttribute('aria-haspopup', 'dialog'); pill.setAttribute('aria-description', 'Opens the details'); }
  else { pill.removeAttribute('aria-haspopup'); pill.removeAttribute('aria-description'); }
}
export function syncDetails(): void {
  const has = viewHasDetails(state.tab);
  pillOpens(has);
  if (!has && state.right === 'open') { setState({ right: 'closed' }); return; }
  const btn = els().btnRight;
  if (btn.hidden === has) btn.hidden = !has;
}

const typingIn = (n: Element | null): boolean => !!n && (n.matches('input, textarea, select, [contenteditable="true"], [role="textbox"]') || !!n.closest('[contenteditable="true"]'));
const layerOpen = (): boolean => !els().palette.hidden || !!kit.topDialog() || !!popover.current;

function selectAll(e: KeyboardEvent): void {
  e.preventDefault();
  const a = getSelection()?.anchorNode, from = (a instanceof Element ? a : a?.parentElement) ?? document.activeElement;
  const col = from instanceof Element ? from.closest('.ss-col, .bt-col') : null;
  if (!col) return;
  const r = document.createRange(), s = getSelection();
  r.selectNodeContents(col); s?.removeAllRanges(); s?.addRange(r);
}

function onKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing || document.getElementById('hx-app')?.hasAttribute('data-first-run')) return;
  if (leaderActive() && leaderKey(e)) return;
  if (e.code === 'KeyA' && (isMac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && !typingIn(document.activeElement)) { selectAll(e); return; }
  const c = classifyKey(e, { isMac, typing: typingIn(document.activeElement), layerOpen: layerOpen() });
  if (!c) return;
  const cmd = c.command;
  if (c.preventDefault) e.preventDefault();
  const el = els();
  switch (cmd.type) {
    case 'escape': {
      if (!el.palette.hidden) { e.preventDefault(); closePalette(); return; }
      if (layerOpen()) return;
      const L = getLayout();
      if (state.right === 'open' && L && L.rightMode === 'overlay') { e.preventDefault(); setState({ right: 'closed' }); return; }
      if (state.left === 'open' && L && L.leftMode === 'overlay') { e.preventDefault(); setState({ left: prefs.collapse }); return; }
      const r = regionOf(document.activeElement);
      if (r === 'composer' || r === 'panel') { e.preventDefault(); focusRegion('messages', { fresh: true }); }
      return;
    }
    case 'region': cycleRegion(cmd.dir); return;
    case 'attention': nextAttention(cmd.dir); return;
    case 'palette-toggle': if (el.palette.hidden) openPalette({}); else closePalette(); return;
    case 'palette-items': openPalette({ scope: 'items' }); return;
    case 'find': if (callProvided('find', { tab: state.tab, from: 'keyboard' })) e.preventDefault(); return;
    case 'new': closePalette(true); newThing(); return;
    case 'sidebar-toggle': toggle('left'); return;
    case 'sidebar-hide-toggle': setState({ left: state.left === 'closed' ? 'open' : 'closed' }); return;
    case 'details': togglePanel(); return;
    case 'dock-toggle': toggle('dock'); return;
    case 'dock-expand': toggleDockExpand(); return;
    case 'stop': if (callProvided('stop', { tab: state.tab, from: 'keyboard' })) e.preventDefault(); return;
    case 'back': go(-1); return;
    case 'forward': go(1); return;
    case 'settings': openSettings(cmd.section); return;
    case 'light-dark': toggleLightDark(); return;
    case 'keys': openKeys(); return;
    case 'store': openStore(); return;
    case 'leader': startLeader(cmd.withMod); return;
    case 'tab': closePalette(true); setState({ tab: cmd.tab }); return;
    case 'composer': focusRegion('composer'); return;
    default: return;
  }
}

function slotFor(name: SlotName): HTMLElement | null {
  switch (name) {
    case 'session-list': return document.getElementById('hx-list-session');
    case 'bots-list': return document.getElementById('hx-list-bots');
    case 'session': return document.getElementById('hx-view-session');
    case 'bots': return document.getElementById('hx-view-bots');
    case 'session-right': return document.getElementById('hx-right');
    case 'dock': return document.getElementById('hx-dock');
    default: return null;
  }
}
function mountModule(name: SlotName): void {
  const mod = registered(name), slot = slotFor(name);
  if (!mod || !slot) { if (slot) notice(slot, name); return; }
  try { mod.mount(slot); slot.dataset['module'] = name; }
  catch (err) { log.error('module "' + name + '" failed to mount', err); notice(slot, name); }
}
function notice(slot: HTMLElement, name: string): void {
  slot.innerHTML = kit.html.scrollFrame({ class: 'hx-stub', body: '<div class="hx-stub-empty">' + kit.html.emptyState({ text: 'The ' + name + ' part didn’t load.', action: 'Reload' }) + '</div>' });
  slot.querySelector('.hx-stub-empty button')?.addEventListener('click', () => { location.reload(); });
  publishTargets();
  slot.dataset['module'] = name + ' (failed)';
}

export function boot(): void {
  if (sh.booted) return;
  const app = $('#hx-app');
  sh.app = app;
  veiled(app, () => { bootIn(app); });
}
function bootIn(app: HTMLElement): void {
  drawChrome(app);
  drawSideLists(app);
  drawSideHead(app);
  drawSideFoot(app);
  $('#hx-palette', app).replaceChildren(kit.commandPalette({ id: 'hx-palette', label: 'Search and commands', placeholder: 'Search sessions, bots and commands', groups: [] }));
  sh.el = collectEls();
  const el = els();

  $$('[data-icon]', app).forEach((n) => { n.outerHTML = icon(n.dataset['icon'] ?? ''); });

  watchReaders(); mountNotices();

  mountSettings($<HTMLDialogElement>('#hx-settings', app));

  el.btnNew.setAttribute('aria-keyshortcuts', ariaKeys('mod+shift+O'));
  for (const n of $$('[data-kbd]', app)) n.setAttribute('aria-keyshortcuts', ariaKeys(n.dataset['kbd'] ?? ''));

  seedAttention();

  const asked = urlQuery.get('theme');
  if (asked === 'light' || asked === 'dark') { themeApi.use(asked); state.theme = themeApi.scheme(); }
  syncV7Theme();
  applyLook(loadLook(), (scheme) => { if (state.theme !== scheme) setState({ theme: scheme }); });
  applyChromePrefs(app);

  applyState();
  computeNow();
  pushHistory({ tab: state.tab, sel: null });
  wire();

  sh.booted = true;
  mountStaged(mountModule, (name) => { try { registered(name)?.prepare?.(); } catch (err) { log.error('module "' + name + '" failed to prepare', err); } });
  publishTargets();
  setBeforeEmit(beforeEvent);
  wireIntent(app);

  emit('hx:state', { state, changed: ['tab', 'left', 'right', 'dock', 'theme', 'orbGrow', 'dockCentred', 'dockCompact'], initial: true });
  emit('hx:tab', { tab: state.tab, initial: true });
  syncDetails();
  layoutNow(false);
  const covered = !!document.querySelector('.hx-first-run');
  void (covered ? new Promise<void>((r) => { requestAnimationFrame(() => requestAnimationFrame(() => r())); }) : orbsDrawn($('#hx-dock', app), REVEAL_WAIT_MS)).then(() => {
    app.classList.remove('is-veiled', 'is-booting'); emit('hx:ready', { state });
  });
  if (document.fonts && document.fonts.ready) void document.fonts.ready.then(() => queueLayout(false));
}

function wire(): void {
  const app = sh.app, el = els();
  setStateHooks({
    apply: () => { mountShown(); applyState(); },
    after: (changed, patch) => {
      if (changed.includes('tab') && !patch._fromHistory) pushHistory({ tab: state.tab, sel: sh.selection[state.tab] });
      if (changed.some((k) => k === 'left' || k === 'right' || k === 'dock' || k === 'tab')) queueLayout(true);
      if (changed.some((k) => k === 'tab' || k === 'right')) queueMicrotask(syncDetails);
    }
  });
  el.btnLeft.addEventListener('click', () => toggle('left'));
  $('#hx-chrome', app).addEventListener('click', (e) => { if ((e.target as Element).closest('#hx-btn-search')) openPalette({}); });
  el.btnRight.addEventListener('click', () => togglePanel());
  el.btnTitle.addEventListener('click', () => togglePanel());
  wireWindowControls();
  wireUiSize();

  sh.seg.tabs?.addEventListener('ui:change', (e) => { e.preventDefault(); setState({ tab: (e as CustomEvent<{ value: string }>).detail.value }); });
  el.btnNew.addEventListener('click', () => openNewMenu(el.btnNew));
  el.btnStore.addEventListener('click', () => openStore());

  el.btnAccount.addEventListener('click', openMenu);
  el.btnSettings.addEventListener('click', () => openSettings());

  wireDialogs();
  on('hx:theme', (d) => {
    if (d.from === 'app') syncV7Theme();
    followScheme(d.scheme);
    queueLayout(false);
  });
  on('hx:chrome', () => { applyChromePrefs(app); queueLayout(true); });

  el.palInput.addEventListener('input', () => { resetActive(); renderPalette(); });
  el.palette.addEventListener('ui:select', (e) => { runPal(+(e as CustomEvent<{ value: string }>).detail.value); });
  el.palette.addEventListener('pointerdown', (e) => { if (e.target === el.palette) { e.preventDefault(); closePalette(); } });

  el.scrim.addEventListener('click', () => {
    const L = getLayout();
    if (state.right === 'open' && L && L.rightMode === 'overlay') setState({ right: 'closed' });
    if (state.left === 'open' && L && L.leftMode === 'overlay') setState({ left: prefs.collapse });
  });

  app.addEventListener('focusin', (e) => { rememberFocus(e.target as Element); });
  document.addEventListener('focusout', (e) => { const t = e.target as Element; if (t && t.hasAttribute && t.hasAttribute('data-hx-region-focus')) { t.removeAttribute('data-hx-region-focus'); t.removeAttribute('tabindex'); } });

  window.addEventListener('keydown', onKey);
  let lastW = 0, lastH = 0, resizeTimer = 0;
  new ResizeObserver(() => {
    if (app.clientWidth === lastW && app.clientHeight === lastH) return;
    const W = app.clientWidth, wasW = lastW;
    lastW = W; lastH = app.clientHeight;
    followWindowWidth(W, wasW);
    markResized();
    queueLayout(false);
    if (!wasW) return;
    app.classList.add('is-resizing');
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => app.classList.remove('is-resizing'), 160);
  }).observe(app);
  window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if ((TABS as readonly string[]).includes(t)) setState({ tab: t }); });

  on('hx:bot-select', (d) => {
    if (!d || !d.id) return;
    sh.selection.bots = d.id;
    if (d.from !== 'history') { if (state.tab !== 'bots') setState({ tab: 'bots' }); pushHistory({ tab: 'bots', sel: d.id }); }
    updateTitle();
  });
  on('hx:session-select', (d) => {
    if (!d || !d.id) return;
    sh.selection.session = d.id;
    if (d.from !== 'history') { if (state.tab !== 'session') setState({ tab: 'session' }); pushHistory({ tab: 'session', sel: d.id }); }
    updateTitle();
  });
  on('hx:title', (d) => {
    if (!d) return;
    const bots = data().bots.snapshot().bots, members = d.members?.map((id) => bots.find((b) => b.id === id)).filter((b): b is NonNullable<typeof b> => !!b);
    const own = d.bot ? bots.find((b) => b.id === d.bot) ?? (d.look && d.look.id === d.bot ? d.look : undefined) : undefined;
    setTitleOverride((TABS as readonly string[]).includes(d.tab ?? '') ? (d.tab as Tab) : state.tab, d.title || d.text || null, members?.length ? { members } : own ? { bot: own } : d.icon ? { icon: d.icon } : d.sub != null ? { sub: d.sub || null } : null);
    updateTitle();
    syncDetails();
  });
  on('hx:details', () => { syncDetails(); });
  on('hx:layout', () => { fitChrome(); });
  on('hx:rail-drawn', () => { updateAttentionDots(); });
  on('hx:open-settings', (d) => { if (d) openSettings(d.section, d.find, d.focus); });
  on('hx:open-store', (d) => { openStore(d?.screen); });
  on('hx:open-panel', (d) => { if (!viewHasDetails(state.tab)) return; if (d && d.from !== 'shell' && state.right !== 'open') setState({ right: 'open' }); else queueLayout(true); });
  on('hx:attention', (d) => { if (d) reportAttention(d.source || 'unknown', d.count, d.tab, d.ids); });
  on('hx:view-inset', (d) => {
    if (!d) return;
    const t: Tab = (TABS as readonly string[]).includes(d.tab ?? '') ? (d.tab as Tab) : state.tab;
    setInset(t, +(d.left ?? 0) || 0, +(d.right ?? 0) || 0);
    if (t === state.tab) queueLayout(true);
  });
  on('hx:notify', (d) => { if (d) kit.notify(d.text || d.message || ''); });
  on('hx:dock', (d) => {
    if (!d) return;
    if (d.mode === 'off') { if (state.dock !== 'off') setState({ dock: 'off' }); return; }
    if (typeof d.height === 'number' && setDockHeight(d.height)) queueLayout(true);
  });
  data().sessions.list.subscribe(() => updateTitle());
  data().bots.subscribe((ev) => { if (ev.type === 'bot' || ev.type === 'bot-created' || ev.type === 'bot-archived') updateTitle(); });
  const style = document.createElement('style');
  style.textContent = '.hx.is-resizing, .hx.is-resizing * { transition: none !important; }';
  document.head.appendChild(style);
}
