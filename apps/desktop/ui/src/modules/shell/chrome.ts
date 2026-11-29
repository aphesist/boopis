/* The shell's chrome on the v7 kit (DESIGN-SYSTEM.md v7 7, 12.1, 19; screens 11 to 13): no title bar. A 56 px drag region holds
   the kit's WindowChrome: the sidebar toggle over the rail, the title pill centred on the window (the open bot's orb, a room's
   stack, or a session's glyph, and the name; it opens the details), the search hint (S5: "Search ctrl K", it opens the palette),
   the details button and the thin window glyphs. The open sidebar's head is the Sessions / Bots pill and New (screen 13); its
   foot is you, Store and Settings (screen 12). Each surface already on the kit is a v7 root (`data-ui="v7"` and `data-theme`): the
   chrome, the sidebar and the rail, the Bots tab's view, the floating Notice's layer and the dock, in the theme the scheme of the v6 preset
   picks, until Settings > Appearance moves to v7's own themes (w33/settings-store). The surfaces still on v6 (the session,
   the palette, the dialogs) keep v6's tokens until their wave C branches move them; then the root moves up to the body. */
import { emit } from '../../core/bus';
import { $, frag } from '../../core/dom';
import { esc, kit } from '@boopis/ui';
import type { BotLike } from '@boopis/ui';
import { data } from '../../data';
import { loadChrome } from '../../core/settings';
import { themeApi } from '../../styles/theme';
import { sh } from './ctx';

/** the v7 root follows the scheme of the active theme: dark, or light (Bone) */
/* the app's root is the v7 root (the repass: every screen is drawn from the approved boards, on v7's neutral tokens, never v6's warm
   theme); the surfaces listed after it were roots of their own before and keep the attributes other code selects on */
export const V7_SURFACES = ['#hx-app', '#hx-chrome', '#hx-side', '#hx-view-bots', '#hx-notify', '#hx-dock', '#hx-settings'] as const;
let lastMode = '';
export function syncV7Theme(): void {
  const mode = themeApi.scheme() === 'light' ? 'light' : 'dark';
  /* the body too: the window's ground is the theme's v7 ground from the first paint, behind the first run and before the shell boots
     (owner test 1: a frame of v6's warm ground showed between the first run and the app) */
  for (const n of [document.body, ...V7_SURFACES.map((sel) => document.querySelector<HTMLElement>(sel))]) { if (n) { n.setAttribute('data-ui', 'v7'); n.setAttribute('data-theme', mode); } }
  if (mode === lastMode) return;
  lastMode = mode;
  /* orbs re-read the colours they resolved (the boopis bot's ink, the cut-out eyes): the app's one theme event, as kit.applyTheme says it */
  emit('hx:theme', { preset: 'v7-' + mode, scheme: mode });
}

/** the search control's handles (the shell wires the click once, by delegation on the chrome) */
const SEARCH_PARTS = { id: 'hx-btn-search', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' };
const searchShows = (): 'hint' | 'button' | 'pill' | 'off' => { const c = loadChrome(); return c.search ? c.searchAs : 'off'; };
/** Settings › General › Layout (board 14): the rail's size (written on the window's root and the layout's probe, which read its width)
    and how search shows (the hint, a button, a pill, or none: ctrl K and the palette's other ways still open it) */
export function applyChromePrefs(app: HTMLElement): void {
  const c = loadChrome();
  for (const n of [app, document.querySelector<HTMLElement>('.hx-probe')]) { if (!n) continue; if (c.rail === 'auto') n.removeAttribute('data-rail-size'); else n.setAttribute('data-rail-size', c.rail); }
  const old = app.querySelector<HTMLElement>('#hx-btn-search, [data-search-slot]');
  const shows = searchShows();
  const next = shows === 'off' ? frag('<span data-search-slot hidden></span>') : frag(kit.html.searchHint({ shows, attrs: SEARCH_PARTS }));
  if (shows !== 'off') kit.wire(next);
  if (old) old.replaceWith(next);
  if (sh.el) sh.el.btnSearch = shows === 'off' ? null : (next as HTMLButtonElement);
}

export function drawChrome(app: HTMLElement): void {
  const host = $('#hx-chrome', app);
  host.replaceChildren(kit.windowChrome({
    title: '', search: searchShows() === 'off' ? 'hint' : searchShows(),
    parts: {
      toggle: { id: 'hx-btn-left', 'aria-controls': 'hx-side', 'aria-expanded': 'true', 'data-kbd': 'mod+B', 'data-tip-pos': 'bottom' },
      title: { id: 'hx-btn-title' },
      search: SEARCH_PARTS,
      details: { id: 'hx-btn-right', 'aria-controls': 'hx-right-shell', 'aria-expanded': 'false', 'data-kbd': 'mod+I' },
      windowGroup: { role: 'group', 'aria-label': 'Window' },
      min: { id: 'hx-btn-min', 'data-win': 'min' }, max: { id: 'hx-btn-max', 'data-win': 'max', 'aria-label': 'Full screen', 'data-tip': 'Full screen' },
      close: { id: 'hx-btn-close', 'data-win': 'close' }
    }
  }));
  host.querySelector('.k7-chrome__wc')?.classList.add('hx-win');
}

/** the open sidebar's head: Sessions / Bots (the kit's Segmented, a tab list over the two lists) and New, a floating 36 circle */
export function drawSideHead(app: HTMLElement): void {
  const seg = kit.segmented({
    label: 'View', variant: 'tabs', value: 'session', attrs: { id: 'hx-seg' },
    items: [
      { value: 'session', label: 'Sessions', controls: 'hx-list-session', id: 'hx-tab-session', keys: 'alt+1', dot: false },
      { value: 'bots', label: 'Bots', controls: 'hx-list-bots', id: 'hx-tab-bots', keys: 'alt+2', dot: false }
    ]
  });
  seg.classList.add('hx-seg');
  $('#hx-seg', app).replaceWith(seg);
  sh.seg.tabs = seg;
  const add = kit.iconButton({ icon: 'plus', label: 'New session', variant: 'tinted', keys: 'mod+shift+O', attrs: { id: 'hx-btn-new', 'data-tip-pos': 'bottom' } });
  add.classList.add('hx-new');
  $('#hx-btn-new', app).replaceWith(add);
}

/** the foot: you (the account menu), Store and Settings: the kit's SidebarFoot */
export function drawSideFoot(app: HTMLElement): void {
  const U = data().user.get();
  const foot = $('#hx-foot', app);
  foot.replaceChildren(kit.sidebarFoot({ name: U.name, parts: { account: { id: 'hx-btn-account' }, store: { id: 'hx-btn-store' }, settings: { id: 'hx-btn-settings' } } }));
}

/** select a tab of the kit's Segmented without telling anyone (the state did it) */
export function selectTab(seg: HTMLElement, value: string): void {
  const items = [...seg.querySelectorAll<HTMLButtonElement>('.k7-seg__item')];
  items.forEach((b, i) => {
    const on = b.dataset['value'] === value;
    b.setAttribute('aria-selected', String(on));
    if (document.activeElement !== b) b.tabIndex = on ? 0 : -1;
    if (on) seg.style.setProperty('--i', String(i));
  });
}

/* ── the title pill: the open bot's orb (24), a room's stack, or a session's glyph, then the name ── */
export interface TitleLead { bot?: BotLike | null; members?: readonly BotLike[] | null; icon?: string | null; /** a session's branch, after its name */ sub?: string | null }
let leadSig = '';
export function setTitle(name: string, lead: TitleLead, label: string): void {
  const pill = sh.el?.btnTitle;
  if (!pill) return;
  const sig = lead.members?.length ? 'm:' + lead.members.map((m) => m.id + (m.color ?? '') + (m.shape ?? '')).join() : lead.bot ? 'b:' + lead.bot.id + (lead.bot.color ?? '') + (lead.bot.shape ?? '') : 'i:' + (lead.icon ?? '');
  const nameEl = pill.querySelector('.k7-title__name');
  if (nameEl && nameEl.textContent !== name) nameEl.textContent = name;
  /* a session's branch follows its name (board S20) */
  const subEl = pill.querySelector('.k7-title__sub');
  if (!lead.sub) subEl?.remove();
  else if (subEl) { if (subEl.textContent !== lead.sub) subEl.textContent = lead.sub; }
  else nameEl?.insertAdjacentHTML('afterend', ' <span class="k7-title__sub k7-mono">' + esc(lead.sub) + '</span>');   /* a word break before it: the pill's name holds its visible words (the pill is a flex row: the space takes no room) */
  if (sig !== leadSig) {
    leadSig = sig;
    const next = frag(kit.html.titlePill({ title: name, ...(lead.members?.length ? { members: lead.members } : lead.bot ? { bot: lead.bot } : lead.icon ? { icon: lead.icon } : {}) }));
    const old = pill.querySelector('.k7-title__name')?.previousElementSibling;
    if (old) old.remove();
    /* the lead's markup is written into the page (an orb made in a template and moved in is not painted by its worker) */
    const newLead = next.querySelector('.k7-title__name')?.previousElementSibling;
    if (newLead) pill.insertAdjacentHTML('afterbegin', newLead.outerHTML);
    pill.toggleAttribute('data-lead', !!newLead);
  }
  pill.setAttribute('aria-label', label);
}
