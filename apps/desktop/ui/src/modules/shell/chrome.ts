import { emit } from '../../core/bus';
import { $, frag } from '../../core/dom';
import { botState, drawnColour, esc, followState, forgetState, isInkBot, kit, lookOf, oc, paintLook } from '@boopis/ui';
import type { BotLike } from '@boopis/ui';
import { data } from '../../data';
import { loadChrome } from '../../core/settings';
import { themeApi } from '../../styles/theme';
import { sh } from './ctx';

export const V7_SURFACES = ['#hx-app', '#hx-chrome', '#hx-side', '#hx-view-bots', '#hx-notify', '#hx-dock', '#hx-settings'] as const;
let lastMode = '';
export function syncV7Theme(): void {
  const mode = themeApi.scheme();
  for (const n of [document.body, ...V7_SURFACES.map((sel) => document.querySelector<HTMLElement>(sel))]) { if (n) { n.setAttribute('data-ui', 'v7'); n.setAttribute('data-theme', mode); } }
  if (mode === lastMode) return;
  lastMode = mode;
  emit('hx:theme', { scheme: mode, from: 'kit' });
}

const SEARCH_PARTS = { id: 'hx-btn-search', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' };
const searchShows = (): 'hint' | 'button' | 'pill' | 'off' => { const c = loadChrome(); return c.search ? c.searchAs : 'off'; };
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

export function drawSideLists(app: HTMLElement): void {
  const lists = (['session', 'bots'] as const).map((k) => kit.scrollFrame({ ground: 'side', stable: true, class: 'hx-list', frameAttrs: { 'data-list': k }, attrs: { id: 'hx-list-' + k, role: 'tabpanel', 'aria-labelledby': 'hx-tab-' + k } }));
  $('#hx-sidebar-list', app).replaceChildren(...lists);
  $('#hx-side', app).append(kit.scrollFrame({ ground: 'side', bare: true, class: 'hx-rail', frameAttrs: { 'aria-hidden': 'true' }, attrs: { id: 'hx-rail' } }));
}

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

export function drawSideFoot(app: HTMLElement): void {
  const U = data().user.get();
  const foot = $('#hx-foot', app);
  foot.replaceChildren(kit.sidebarFoot({ name: U.name, parts: { account: { id: 'hx-btn-account' }, store: { id: 'hx-btn-store' }, settings: { id: 'hx-btn-settings' } } }));
}

export function selectTab(seg: HTMLElement, value: string): void {
  const items = [...seg.querySelectorAll<HTMLButtonElement>('.k7-seg__item')];
  items.forEach((b, i) => {
    const on = b.dataset['value'] === value;
    b.setAttribute('aria-selected', String(on));
    if (document.activeElement !== b) b.tabIndex = on ? 0 : -1;
    if (on) seg.style.setProperty('--i', String(i));
  });
}

export interface TitleLead { bot?: BotLike | null; members?: readonly BotLike[] | null; icon?: string | null; sub?: string | null }
const LAYERS = ['orb', 'stack', 'icon'] as const;
type LeadKind = typeof LAYERS[number] | 'none';
let stackSig = '', iconSig = '';
function leadBox(pill: HTMLElement): HTMLElement {
  let box = pill.querySelector<HTMLElement>(':scope > .k7-title__lead');
  if (!box) {
    pill.querySelector('.k7-title__name')?.previousElementSibling?.remove();
    pill.insertAdjacentHTML('afterbegin', '<span class="k7-title__lead" aria-hidden="true" data-show="none">' + LAYERS.map((l) => '<span class="k7-title__layer" data-layer="' + l + '"></span>').join('') + '</span>');
    box = pill.querySelector<HTMLElement>(':scope > .k7-title__lead') as HTMLElement;
  }
  return box;
}
function leadHTML(o: Parameters<typeof kit.html.titlePill>[0]): string {
  const next = frag(kit.html.titlePill(o));
  return next.querySelector('.k7-title__name')?.previousElementSibling?.outerHTML ?? '';
}
function paintLead(pill: HTMLElement, lead: TitleLead): LeadKind {
  const kind: LeadKind = lead.members?.length ? 'stack' : lead.bot ? 'orb' : lead.icon ? 'icon' : 'none';
  const box = leadBox(pill), layer = (k: string): HTMLElement => box.querySelector<HTMLElement>('[data-layer="' + k + '"]') as HTMLElement;
  if (kind === 'orb' && lead.bot) {
    const L = layer('orb'), b = lead.bot;
    const orb = L.querySelector<HTMLElement>('orb-avatar');
    // HAZARD: an orb made in a template and moved into the page is not painted by its worker, so it is written in place as markup.
    if (!orb) L.innerHTML = leadHTML({ title: '', bot: b });
    else {
      const wrap = orb.closest<HTMLElement>('.ui-orb');
      if (wrap && b.id && wrap.getAttribute('data-bot') !== b.id) { wrap.setAttribute('data-bot', b.id); forgetState(orb, botState(b).reaction); }
      const ink = isInkBot(b), was = orb.hasAttribute('data-ink');
      const reshape = ink ? !was : orb.getAttribute('shape') !== (b.shape ?? 'circle'), recolour = ink ? false : was || orb.getAttribute('color') !== drawnColour(b.color ?? '');
      paintLook(orb, lookOf(b));
      if (isInkBot(b)) { orb.setAttribute('data-ink', ''); orb.setAttribute('color', 'var(--text-strong)'); orb.setAttribute('shape', 'squircle'); }
      else if (orb.hasAttribute('data-ink')) { orb.removeAttribute('data-ink'); paintLook(orb, lookOf(b)); }
      if (reshape) oc(orb, 'poke', 0.5, { react: false }); else if (recolour) oc(orb, 'blink');
      if (b.name) orb.setAttribute('label', b.name);
    }
    followState(L.querySelector('orb-avatar'), botState(b).reaction);
  }
  if (kind === 'stack' && lead.members) {
    const sig = lead.members.map((m) => (m.id ?? '') + (m.color ?? '') + (m.shape ?? '')).join();
    if (sig !== stackSig) { stackSig = sig; layer('stack').innerHTML = leadHTML({ title: '', members: lead.members }); }
  }
  if (kind === 'icon' && lead.icon && lead.icon !== iconSig) { iconSig = lead.icon; layer('icon').innerHTML = leadHTML({ title: '', icon: lead.icon }); }
  if (box.dataset['show'] !== kind) box.dataset['show'] = kind;
  return kind;
}
export function setTitle(name: string, lead: TitleLead, label: string): void {
  const pill = sh.el?.btnTitle;
  if (!pill) return;
  const nameEl = pill.querySelector('.k7-title__name');
  if (nameEl && nameEl.textContent !== name) nameEl.textContent = name;
  const subEl = pill.querySelector('.k7-title__sub');
  if (!lead.sub) subEl?.remove();
  else if (subEl) { if (subEl.textContent !== lead.sub) subEl.textContent = lead.sub; }
  else nameEl?.insertAdjacentHTML('afterend', ' <span class="k7-title__sub k7-mono">' + esc(lead.sub) + '</span>');
  const kind = paintLead(pill, lead);
  pill.toggleAttribute('data-lead', kind !== 'none');
  pill.setAttribute('aria-label', label);
  if (pill.dataset['tip'] !== name) pill.dataset['tip'] = name;
  fitChrome();
}

let fitQueued = 0;
export function fitChrome(): void {
  if (fitQueued) return;
  fitQueued = requestAnimationFrame(() => { fitQueued = 0; fitNow(); });
}
function fitNow(): void {
  const bar = sh.el?.btnTitle?.closest<HTMLElement>('.k7-chrome'); if (!bar) return;
  const centre = bar.querySelector<HTMLElement>('.k7-chrome__centre'), end = bar.querySelector<HTMLElement>('.k7-chrome__end'), hint = end?.querySelector<HTMLElement>('.k7-search-hint, .k7-search-pill');
  if (!centre || !end) return;
  const gap = 8;
  centre.style.removeProperty('--title-max');
  if (hint) hint.removeAttribute('data-compact');
  const pill = centre.getBoundingClientRect(), endL = end.getBoundingClientRect().left;
  if (pill.right + gap <= endL || !pill.width) return;
  if (hint) hint.setAttribute('data-compact', '');
  const endL2 = end.getBoundingClientRect().left, mid = pill.left + pill.width / 2;
  if (pill.right + gap > endL2) centre.style.setProperty('--title-max', Math.max(0, 2 * (endL2 - gap - mid)) + 'px');
}
