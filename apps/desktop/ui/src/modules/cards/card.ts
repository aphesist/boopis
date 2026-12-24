import { emit } from '../../core/bus';
import { nid, reduced } from '../../core/dom';
import { kit } from '@boopis/ui';
import type { CardKind, CardOpts, CardSize } from '@boopis/ui';
import { KINDS } from './kinds';
import { bot, expiryText, parts } from './parts';
import { LIVE_FORM, dropSecrets, formKey, newFormState, wireForm } from './form';
import type { FormState } from './form';
import { animate, easeToken, motion } from './motion';
import type { Ctx, Data, Kind } from './types';
import { asV7 } from '../session/s0';

export interface CardActionDetail { kind: CardKind; action: string; data: Data; state: string; value: string | null | undefined; card: HxCard }
export interface CardStateDetail { kind: CardKind; state: string; prev: string; data: Data; card: HxCard }

const LIVE = new Set<HxCard>();
let lastAttn = -1, attnQueued = false;
export function emitAttention(): void {
  if (attnQueued) return;
  attnQueued = true;
  queueMicrotask(() => {
    attnQueued = false;
    let n = 0;
    for (const c of LIVE) if (c.attn()) n++;
    if (n !== lastAttn) { lastAttn = n; emit('hx:attention', { source: 'cards', count: n }); }
  });
}

function swapRegion(el: HTMLElement, html: string): void {
  if (el.childNodes.length) {
    const g = el.cloneNode(true) as HTMLElement;
    g.removeAttribute('data-r'); g.removeAttribute('id');
    for (const n of g.querySelectorAll('[id]')) n.removeAttribute('id');
    g.classList.add('cd-ghost'); g.setAttribute('aria-hidden', 'true'); g.inert = true;
    g.style.cssText += ';position:absolute;margin:0;pointer-events:none;left:' + el.offsetLeft + 'px;top:' + el.offsetTop + 'px;width:' + el.offsetWidth + 'px';
    el.parentNode?.appendChild(g);
    const a = g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduced() ? 1 : 90, easing: easeToken(), fill: 'forwards' });
    a.onfinish = () => g.remove();
  }
  el.innerHTML = html;
  if (html) animate(el, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { preset: 'fade', delay: 70, fill: 'backwards' });
}

export class HxCard extends HTMLElement {
  kind!: CardKind;
  state!: string;
  data!: Data;
  size!: CardSize;
  opts!: CardOpts;
  formState: FormState | null = null;
  syncing = false;
  private K!: Kind;
  private cardId = '';
  private sig = '';
  at = 0;
  private live: HTMLElement | null = null;
  private region: HTMLElement | null = null;
  private expiresAt = 0;
  private timer = 0;
  private hAnim: Animation | null = null;

  connectedCallback(): void {
    if (!this.kind) return;
    LIVE.add(this);
    if (!this.hasAttribute('data-ui') && !this.parentElement?.closest('[data-ui="v7"]')) {
      if (this.dataset['ground'] === 'dock') kit.applyTheme(this, { theme: 'dark' }); else asV7(this);
    }
    this.tick();
    emitAttention();
  }
  disconnectedCallback(): void {
    LIVE.delete(this);
    clearInterval(this.timer); this.timer = 0;
    emitAttention();
  }

  init(kind: CardKind, d: Data, opts: CardOpts): void {
    if (!d.from && d.bot && bot(d.bot)) d.from = d.bot;
    this.kind = kind; this.data = d; this.opts = opts; this.K = KINDS[kind];
    this.formState = newFormState(); if (!d.id) d.id = nid('form-');
    this.size = opts.size ?? 'inline';
    this.cardId = nid('cd'); this.sig = '';
    this.state = opts.state ?? d.state ?? (d.resolved ? ({ submitted: 'done', cancelled: 'cancelled', expired: 'expired' } as const)[d.resolved] : this.K.initial);
    delete d.state;
    if (!this.K.states.includes(this.state)) this.state = this.K.initial;
    this.at = d.decidedAt || Date.now();
    this.dataset['kind'] = kind; this.dataset['size'] = this.size;
    if (opts.ground) this.dataset['ground'] = opts.ground;
    this.innerHTML = '<div data-r="whole"></div>';
    const live = document.createElement('span');
    live.className = 'ui-sr'; live.setAttribute('aria-live', 'polite'); live.setAttribute('role', 'status');
    this.append(live); this.live = live;
    this.region = this.querySelector<HTMLElement>('[data-r]');
    this.armExpiry(false);
    this.addEventListener('click', (e) => this.onClick(e));
    this.addEventListener('keydown', (e) => this.onKey(e));
    this.renderCard(false);
    if (opts.enter) animate(this, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { preset: 'settle' });
  }

  private ctx(): Ctx {
    const K = this.K;
    const c: Ctx = { d: this.data, s: this.state, size: this.size, id: this.cardId, at: clock(this.at), card: this, plain: '', tone: 'none', owe: '' };
    try { c.plain = K.text ? String(K.text(c)).replace(/`/g, '') : ''; } catch { c.plain = ''; }
    c.tone = K.tone(c) || 'none';
    c.owe = c.tone === 'red' ? (K.stamp ? K.stamp(c) : 'needs you') : '';
    return c;
  }
  plainText(): string { return this.ctx().plain; }

  update(patch: Record<string, unknown>): this {
    const p = { ...(patch ?? {}) } as Record<string, unknown>;
    const next = p['state'] as string | undefined;
    delete p['state'];
    Object.assign(this.data, p);
    if (next && next !== this.state && this.K.states.includes(next)) return this.setState(next);
    this.renderCard(true);
    return this;
  }

  setState(next: string): this {
    const prev = this.state;
    if (prev === next) return this;
    this.state = next;
    const quiet = this.K.quiet?.[prev + '>' + next];
    if (!quiet) {
      this.at = Date.now();
      if (next === 'open') {
        if (this.expiresAt && this.expiresAt <= Date.now() + 1000) this.expiresAt = 0;
        this.armExpiry(false);
      }
      this.renderCard(true);
      if (this.K.say) this.announce(this.K.say(this.ctx()));
    } else this.dataset['state'] = next;
    this.dispatchEvent(new CustomEvent<CardStateDetail>('hx:card-state', { bubbles: true, composed: true, detail: { kind: this.kind, state: next, prev, data: this.data, card: this } }));
    emitAttention();
    if (!this.syncing && !quiet) syncSiblings(this, next);
    return this;
  }

  announce(text: string): void {
    const live = this.live;
    if (!text || !live) return;
    live.textContent = '';
    setTimeout(() => { live.textContent = text; }, 30);
  }

  attn(): boolean {
    if (this.hasAttribute('data-mirror')) return false;
    return this.K.tone({ d: this.data, s: this.state, size: this.size }) === 'red';
  }

  private renderCard(anim: boolean): void {
    const K = this.K, c = this.ctx(), el = this.region;
    if (!el) return;
    const html = this.size === 'mini' ? K.mini(c) : K.render(c);
    const motionOn = anim && this.isConnected;
    const h0 = motionOn ? this.getBoundingClientRect().height : 0;
    const focusIn = this.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    const focusKey = focusIn && (focusIn.dataset['action'] || (focusIn.hasAttribute('data-hold') ? 'hold' : focusIn.tagName));
    const changed = this.sig !== html;
    if (changed) {
      if (motionOn && this.sig && el.offsetParent) swapRegion(el, html); else el.innerHTML = html;
      this.sig = html;
    }
    this.applyState(c);
    this.hydrateCard();
    if (focusIn && !this.contains(focusIn)) this.restoreFocus(focusKey || '');
    if (motionOn && changed && this.size !== 'mini') this.flipHeight(h0);
  }

  private restoreFocus(key: string): void {
    const live = (sel: string): HTMLElement | null => Array.from(this.querySelectorAll<HTMLElement & { disabled?: boolean }>(sel)).find((x) => !x.closest('.cd-ghost') && !x.disabled) ?? null;
    let t: HTMLElement | null = null;
    if (key === 'hold') t = live('[data-hold]');
    else if (key) t = live('[data-action="' + key + '"]');
    t = t || live('.k7-ask__answers .k7-chip') || live('button');
    if (t) t.focus({ preventScroll: true });
    else { this.tabIndex = -1; this.focus({ preventScroll: true }); }
  }

  private applyState(c: Ctx): void {
    this.dataset['state'] = this.state;
    this.dataset['tone'] = c.tone;
    for (const a of this.querySelectorAll('[data-hx-attention]')) a.removeAttribute('data-hx-attention');
    if (c.owe) {
      const live = (sel: string): HTMLElement | undefined => Array.from(this.querySelectorAll<HTMLElement & { disabled?: boolean }>(sel)).find((x) => !x.closest('.cd-ghost') && !x.disabled);
      const t = live('.k7-ask__fields input:not([type=file]), .k7-ask__fields textarea, .k7-ask__fields [role=radio][tabindex="0"], .k7-ask__fields [role=checkbox], .k7-ask__fields .k7-sel, .k7-ask__choice, [data-action="signin"]') || live('[data-hold]') || live('.k7-ask__answers .k7-chip');
      if (t) t.setAttribute('data-hx-attention', '');
    }
    this.toggleAttribute('data-resolved', this.K.resolved(c));
    if (c.tone === 'pulse') this.setAttribute('aria-busy', 'true'); else this.removeAttribute('aria-busy');
  }

  holdButton(): HTMLButtonElement | null { return Array.from(this.querySelectorAll<HTMLButtonElement>('[data-hold]')).find((x) => !x.closest('.cd-ghost')) ?? null; }

  private hydrateCard(): void {
    const hold = this.holdButton();
    if (hold && !hold.dataset['cdWired']) {
      hold.dataset['cdWired'] = '1';
      if (!hold.closest('[data-kit~="AskCard"]')) kit.wireHold(hold);
      hold.addEventListener('ui:commit', (e) => { if (!this.act('approve')) e.preventDefault(); });
      new MutationObserver(() => {
        if (hold.hasAttribute('data-holding') && (this.state === 'open' || this.state === 'invalid')) this.setState('holding');
        else if (!hold.hasAttribute('data-holding') && this.state === 'holding') this.setState('open');
      }).observe(hold, { attributes: true, attributeFilter: ['data-holding'] });
    }
    wireForm(this);
    this.tick();
  }

  private flipHeight(h0: number): void {
    const h1 = this.getBoundingClientRect().height;
    if (Math.abs(h1 - h0) < 1 || reduced()) return;
    if (this.hAnim) this.hAnim.cancel();
    const m = motion('settle');
    this.style.overflow = 'clip';
    const a = this.animate([{ height: h0 + 'px' }, { height: h1 + 'px' }], m);
    this.hAnim = a;
    const done = (): void => { if (this.hAnim === a) { this.style.overflow = ''; this.hAnim = null; } };
    a.onfinish = done; a.oncancel = done;
  }

  private armExpiry(force: boolean): void {
    if (this.expiresAt && !force) return;
    const d = this.data;
    if (d.expiresAt) { this.expiresAt = +d.expiresAt; return; }
    const m = /expires in (\d+(?:\.\d+)?)\s*(min|s)/i.exec(parts(d.meta).concat(parts(d.expires)).join(' '));
    if (m) this.expiresAt = Date.now() + (+(m[1] ?? 0)) * (m[2] === 'min' ? 60000 : 1000);
  }
  rearmExpiry(): void { this.expiresAt = 0; this.armExpiry(true); this.tick(); }

  private tick(): void {
    if (!this.expiresAt || !LIVE_FORM.includes(this.state) || !this.isConnected) { clearInterval(this.timer); this.timer = 0; return; }
    if (!this.timer) this.timer = window.setInterval(() => this.tick(), 1000);
    const left = this.expiresAt - Date.now();
    for (const s of this.querySelectorAll<HTMLElement>('[data-countdown]')) {
      const t = expiryText(left, s.dataset['countdown'] === 'short');
      if (s.textContent !== t) s.textContent = t;
    }
    if (left <= 0 && this.isConnected) { dropSecrets(this); this.setState('expired'); }
  }

  private onClick(e: MouseEvent): void {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-action]');
    if (!b || b.closest('hx-card') !== this || b.disabled) return;
    const action = b.dataset['action'] ?? '';
    if (['submit', 'signin', 'scope', 'change'].includes(action)) { this.K.act?.(this, action, { el: b, value: b.dataset['value'] }); return; }
    this.act(action, { el: b });
  }

  private onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented) return;
    if (this.size !== 'mini' && LIVE_FORM.includes(this.state)) formKey(this, e);
  }

  act(action: string, x: { value?: string | null | undefined; el?: HTMLElement | undefined } = {}): boolean {
    const detail: CardActionDetail = { kind: this.kind, action, data: this.data, state: this.state, value: x.value, card: this };
    const ok = this.dispatchEvent(new CustomEvent<CardActionDetail>('hx:card-action', { bubbles: true, composed: true, cancelable: true, detail }));
    if (ok && this.K.act) this.K.act(this, action, x);
    return ok;
  }
}
const SHARED = ['receiptText', 'cancelledText', 'answered'] as const;
function syncSiblings(src: HxCard, state: string): void {
  for (const c of LIVE) {
    if (c === src || c.kind !== src.kind || c.data.id !== src.data.id || c.state === state) continue;
    if (!['submitting', 'done', 'cancelled', 'expired'].includes(state) && !(state === 'open' && c.state === 'submitting')) continue;
    c.syncing = true;
    for (const k of SHARED) if (src.data[k] !== undefined) (c.data as Record<string, unknown>)[k] = src.data[k];
    if (c.formState && src.formState) c.formState.vals = { ...src.formState.vals };
    c.at = src.at;
    try { c.setState(state); } finally { c.syncing = false; }
  }
}
const clock = (t: number): string => { const d = new Date(t || Date.now()); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
if (!customElements.get('hx-card')) customElements.define('hx-card', HxCard);

export function create(kind: CardKind, data: Data, opts: CardOpts = {}): HxCard {
  if (!KINDS[kind]) throw new Error('hx cards: unknown kind "' + kind + '"');
  const el = document.createElement('hx-card') as HxCard;
  el.init(kind, { ...(data ?? {}) }, opts);
  return el;
}
declare global { interface HTMLElementTagNameMap { 'hx-card': HxCard } interface HTMLElementEventMap { 'hx:card-action': CustomEvent<CardActionDetail>; 'hx:card-state': CustomEvent<CardStateDetail> } }
