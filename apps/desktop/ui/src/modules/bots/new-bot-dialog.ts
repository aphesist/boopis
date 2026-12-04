/* The New bot popup (the owner, 4 December 2026: "there's no bot creation popup anymore ... i can't name it, i can't choose its shape, color,
   nothing"; earlier: "more like grokbot, less going on"): a small centred kit Dialog that every way into New bot opens first. Three things
   and no more: the bot's orb, its Name (a rolled one is there, a dice and Alt+R roll another) and its Look (the look picker, a rolled look no
   other bot wears is chosen, a dice rolls both). No description (boopis writes it from the interview) and no model (the default, as before).

   The orb at the top is the one orb of the dialog: a look change writes the orb's own attributes, so it morphs and is never drawn again.
   Create keeps its size while the bot is made (`setBusy`), the fields locked; on failure the dialog stays, with one red line and "Try again".
   This file draws and answers the dialog; making the bot and handing over to its chat are new-bot.ts's. */
import { announce, kit, oc, paintLook, rollLook } from '@boopis/ui';
import { el, frag } from '../../core/dom';
import { data } from '../../data';
import { gentleFollow, orbEl, orbWork } from './orbs';
import { lookPicker, lookWords, offeredShapes } from './look-picker';
import type { LookValue } from './look-picker';
import { botNames, isRollKey } from './names';
import { S } from './model';

/** a bot's name stops here (the old form's limit) */
export const NAME_MAX = 60;
const ORB = 96;

export interface NewBotChoice extends LookValue { name: string }
export interface NewBotDialogOpts {
  /** the name and look the dialog opens with */
  name: string;
  look: LookValue;
  /** Create was pressed: the dialog is locked until `fail` or `close` */
  onCreate(choice: NewBotChoice): void;
  /** Cancel, Esc, the close button or a press outside */
  onCancel(): void;
}
export interface NewBotDialog {
  readonly isOpen: boolean;
  /** where the orb stands now, for the hand-off's FLIP */
  rect(): DOMRect;
  /** the bot could not be made: the dialog opens up again with `why` under the fields and Create as "Try again" */
  fail(why: string): void;
  /** the dialog leaves (no animation: the chat's orb takes over the preview's place) */
  close(): void;
}

/** the dialog's own `<dialog>` (index.html has one; a page without it gets one) */
function host(): HTMLDialogElement {
  const have = document.getElementById('hx-new-bot');
  if (have instanceof HTMLDialogElement) return have;
  const d = el('dialog', { class: 'hx-dialog hx-newbot', id: 'hx-new-bot', 'aria-label': 'New bot', 'data-place': 'centre' });
  (document.getElementById('hx-settings')?.parentElement ?? document.body).append(d);
  return d;
}
const FOCUSABLE = 'button, input, [role="radio"], [tabindex]';
const takenName = (name: string): boolean => botNames.taken(name);
const bots = (): ReadonlyArray<{ id: string; name: string; shape: string; color: string }> => (S.bots.length ? S.bots : data().bots.snapshot().bots) as never;

let live: NewBotDialog | null = null;

export function openNewBotDialog(o: NewBotDialogOpts): NewBotDialog {
  if (live) live.close();
  const d = host();
  const look: LookValue = { shape: o.look.shape, color: o.look.color };
  let busy = false, open = true;

  /* the one orb: calm (a lively idle swings a narrow or pointy body's face out of it), looking a little toward what is in use */
  const stage = el('div', { class: 'bt-nb__orb' });
  const orbWrap = orbEl({ name: 'New bot', ...look } as never, ORB, { motion: 'calm' } as never);
  const preview = orbWrap.querySelector('orb-avatar') as HTMLElement;
  preview.setAttribute('shadow', '');
  stage.append(orbWrap);
  const follow = gentleFollow(() => preview, 0.55);

  const nameF = kit.wire(frag(kit.html.field({ id: 'bt-nb-name', label: 'Name', placeholder: 'Name your bot', value: o.name,
    end: kit.html.iconButton({ icon: 'dice', label: 'Roll a name', keys: 'alt+R', variant: 'ghost', attrs: { 'data-dice': '', 'aria-keyshortcuts': 'Alt+R' } }),
    attrs: { maxlength: String(NAME_MAX), autocomplete: 'off', spellcheck: 'false', 'aria-keyshortcuts': 'Alt+R', 'data-new-name': '' } })));
  const nameIn = nameF.querySelector<HTMLInputElement>('input') as HTMLInputElement;
  const nameDice = nameF.querySelector<HTMLButtonElement>('[data-dice]') as HTMLButtonElement;
  const taken = el('p', { class: 'k7-field__error', id: 'bt-nb-name-err', hidden: true });
  nameF.append(taken);

  const lookDice = kit.iconButton({ icon: 'dice', label: 'Surprise me with a colour and shape', tip: 'Surprise me', variant: 'ghost', attrs: { 'data-look-dice': '' } });
  const picker = lookPicker({
    value: look, class: 'bt-look--dialog', aside: lookDice, both: true,
    onPick: (what, now) => {
      if (what === 'shape') { follow.faceOn(560); show(now); oc(preview, 'poke', 0.5, { react: false }); }
      else { show(now); oc(preview, 'blink'); }
    }
  });
  const fail = el('p', { class: 'k7-field__error bt-nb__fail', role: 'alert', hidden: true });

  const dlg = kit.dialog({
    title: 'New bot', scrim: false, id: 'bt-nb-card', body: '',
    actions: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Create', variant: 'primary' }],
    attrs: { 'data-new-bot': '' }
  });
  dlg.classList.add('ui-scroll');   /* a short window or the largest text scrolls the card, the kit's scroller */
  dlg.querySelector('.k7-dialog__body')?.append(stage, nameF, picker.el, fail);
  const close = dlg.querySelector<HTMLElement>('[data-dialog-close]');
  const [cancel, create] = [...dlg.querySelectorAll<HTMLButtonElement>('.k7-dialog__foot .k7-btn')] as [HTMLButtonElement, HTMLButtonElement];
  create.setAttribute('data-go', ''); cancel.setAttribute('data-cancel', '');
  const createLabel = create.querySelector('.k7-btn__label') as HTMLElement;

  /* the look, shown on the orb: only what changed is written, so orb2 morphs */
  function show(now: LookValue): void { look.shape = now.shape; look.color = now.color; paintLook(preview, look); }
  const nameNow = (): string => nameIn.value.trim();
  const off = (b: HTMLElement, on: boolean): void => { if (on) { b.setAttribute('aria-disabled', 'true'); b.setAttribute('data-disabled', ''); } else { b.removeAttribute('aria-disabled'); b.removeAttribute('data-disabled'); } };
  /* Create cannot be pressed with no name or a taken one; the taken name says so under the field (a disabled Button keeps its size) */
  function check(): boolean {
    const n = nameNow(), dupe = !!n && takenName(n);
    taken.hidden = !dupe;
    taken.textContent = dupe ? 'That name is taken.' : '';
    nameF.toggleAttribute('data-error', dupe);
    nameIn.toggleAttribute('aria-invalid', dupe);
    if (dupe) nameIn.setAttribute('aria-describedby', 'bt-nb-name-err'); else nameIn.removeAttribute('aria-describedby');
    off(create, !n || dupe);
    return !!n && !dupe;
  }
  function lock(on: boolean): void {
    busy = on;
    kit.setBusy(create, on);
    orbWork(preview, on ? 'compute' : null);   /* the bot is being made: its orb works (grid eyes and a spin) */
    if (on) create.focus({ preventScroll: true });   /* the Button keeps the focus while the fields lock */
    nameIn.readOnly = on; nameIn.toggleAttribute('data-locked', on);
    for (const b of [nameDice, lookDice] as HTMLElement[]) { if (on) b.setAttribute('disabled', ''); else b.removeAttribute('disabled'); }
    picker.el.toggleAttribute('inert', on);
    off(cancel, on); if (close) { if (on) close.setAttribute('disabled', ''); else close.removeAttribute('disabled'); }
    if (!on) check();
  }
  function rollName(): void {
    if (busy) return;
    const name = botNames.pick({ avoid: nameIn.value });
    nameIn.value = name; check();
    announce('Name: ' + name);
  }
  function rollLookNow(): void {
    if (busy) return;
    const lk = rollLook({ shapes: offeredShapes(), taken: bots(), avoid: look });
    const reshape = lk.shape !== look.shape;
    if (reshape) follow.faceOn(560);
    picker.set(lk); show(lk);
    if (reshape) oc(preview, 'poke', 0.5, { react: false }); else oc(preview, 'blink');
    announce('Look: ' + lookWords(lk));
  }
  function make(): void {
    if (busy || !check()) return;
    fail.hidden = true; createLabel.textContent = 'Create';
    lock(true);
    o.onCreate({ name: nameNow(), shape: look.shape, color: look.color });
  }
  function leave(): void {
    if (busy || !open) return;
    finish(); o.onCancel();
  }
  function finish(): void {
    if (!open) return;
    open = false; live = null;
    orbWork(preview, null);
    follow.dispose();
    d.removeEventListener('keydown', onKey);
    d.removeEventListener('cancel', onCancel);
    d.removeEventListener('click', onClick);
    if (d.open) { try { d.close(); } catch { d.removeAttribute('open'); } }
    d.replaceChildren();
  }
  const onCancel = (e: Event): void => { e.preventDefault(); leave(); };   /* Esc: the dialog leaves through `leave`, never by itself */
  const onClick = (e: MouseEvent): void => { if (e.target === d) leave(); };   /* a press on the backdrop */
  function onKey(e: KeyboardEvent): void {
    if (isRollKey(e)) { e.preventDefault(); e.stopPropagation(); rollName(); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave(); return; }
    const t = e.target as HTMLElement;
    if (e.key === 'Enter' && !e.isComposing && !e.repeat && (t === nameIn || t.matches('[role="radio"]'))) { e.preventDefault(); make(); return; }
    if (e.key !== 'Tab') return;
    /* Tab cycles inside the dialog: a modal dialog would hand the focus to the browser after its last control */
    const stops = [...d.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.tabIndex >= 0 && !n.hasAttribute('disabled') && !n.closest('[inert]') && n.getClientRects().length > 0);
    const first = stops[0], last = stops[stops.length - 1], a = document.activeElement;
    if (!first || !last) return;
    if (e.shiftKey && (a === first || !d.contains(a))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  }

  nameIn.addEventListener('input', () => { check(); });
  nameDice.addEventListener('click', () => { rollName(); nameIn.focus({ preventScroll: true }); });
  lookDice.addEventListener('click', () => { rollLookNow(); });
  create.addEventListener('click', () => { make(); });
  cancel.addEventListener('click', () => { leave(); });
  close?.addEventListener('click', () => { leave(); });
  nameIn.addEventListener('focus', () => { const r = nameIn.getBoundingClientRect(); follow.hold(r.left + r.width / 2, r.top + r.height / 2); });
  nameIn.addEventListener('blur', () => { follow.release(); });
  d.addEventListener('keydown', onKey);
  d.addEventListener('cancel', onCancel);
  d.addEventListener('click', onClick);

  d.replaceChildren(dlg);
  check();
  if (!d.open) { try { d.showModal(); } catch { d.setAttribute('open', ''); } }
  /* orb2 reads the eye colour's var() when the orb is drawn, and the dialog was closed (display: none) then: the eyes came out the body's own
     colour, so the preview had none (seen in the app). Saying it again, now that the dialog is shown, draws them */
  const eyes = preview.getAttribute('eye-color');
  if (eyes) preview.setAttribute('eye-color', eyes);
  nameIn.focus({ preventScroll: true }); nameIn.select();

  const api: NewBotDialog = {
    get isOpen() { return open && d.isConnected; },
    rect: () => preview.getBoundingClientRect(),
    fail(why) {
      if (!open) return;
      lock(false);
      createLabel.textContent = 'Try again';
      fail.textContent = why; fail.hidden = false;
      create.focus({ preventScroll: true });
    },
    close: finish
  };
  live = api;
  return api;
}
