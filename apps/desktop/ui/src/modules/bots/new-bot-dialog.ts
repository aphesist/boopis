import { kit, oc, paintLook } from '@boopis/ui';
import { el, frag } from '../../core/dom';
import { gentleFollow, orbEl, orbWork } from './orbs';
import { lookPicker } from './look-picker';
import type { LookValue } from './look-picker';
import { botNames } from './names';

export const NAME_MAX = 60;
const ORB = 96;

export interface NewBotChoice extends LookValue { name: string }
export interface NewBotDialogOpts {
  name: string;
  look: LookValue;
  onCreate(choice: NewBotChoice): void;
  onCancel(): void;
}
export interface NewBotDialog {
  readonly isOpen: boolean;
  rect(): DOMRect;
  fail(why: string): void;
  close(): void;
}

const kept = new WeakSet<HTMLElement>();
const tabs = (d: HTMLElement): void => { if (!kept.has(d)) { kept.add(d); kit.keepTab(d); } };
function host(): HTMLDialogElement {
  const have = document.getElementById('hx-new-bot');
  if (have instanceof HTMLDialogElement) { tabs(have); return have; }
  const d = el('dialog', { class: 'hx-dialog hx-newbot', id: 'hx-new-bot', 'aria-label': 'New bot', 'data-place': 'centre' });
  (document.getElementById('hx-settings')?.parentElement ?? document.body).append(d);
  tabs(d);
  return d;
}
const takenName = (name: string): boolean => botNames.taken(name);

let live: NewBotDialog | null = null;

export function openNewBotDialog(o: NewBotDialogOpts): NewBotDialog {
  if (live) live.close();
  const d = host();
  const look: LookValue = { shape: o.look.shape, color: o.look.color };
  let busy = false, open = true;

  const stage = el('div', { class: 'bt-nb__orb' });
  const orbWrap = orbEl({ name: 'New bot', ...look } as never, ORB, { motion: 'calm' } as never);
  const preview = orbWrap.querySelector('orb-avatar') as HTMLElement;
  preview.setAttribute('shadow', '');
  stage.append(orbWrap);
  const follow = gentleFollow(() => preview, 0.55);

  const nameF = kit.wire(frag(kit.html.field({ id: 'bt-nb-name', label: 'Name', placeholder: 'Name your bot', value: o.name,
    attrs: { maxlength: String(NAME_MAX), autocomplete: 'off', spellcheck: 'false', 'data-new-name': '' } })));
  const nameIn = nameF.querySelector<HTMLInputElement>('input') as HTMLInputElement;
  const taken = el('p', { class: 'k7-field__error', id: 'bt-nb-name-err', hidden: true });
  nameF.append(taken);

  const picker = lookPicker({
    value: look, class: 'bt-look--dialog', both: true,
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
  dlg.classList.add('ui-scroll');
  dlg.querySelector('.k7-dialog__body')?.append(stage, nameF, picker.el, fail);
  const close = dlg.querySelector<HTMLElement>('[data-dialog-close]');
  const [cancel, create] = [...dlg.querySelectorAll<HTMLButtonElement>('.k7-dialog__foot .k7-btn')] as [HTMLButtonElement, HTMLButtonElement];
  create.setAttribute('data-go', ''); cancel.setAttribute('data-cancel', '');
  const createLabel = create.querySelector('.k7-btn__label') as HTMLElement;

  function show(now: LookValue): void { look.shape = now.shape; look.color = now.color; paintLook(preview, look); }
  const nameNow = (): string => nameIn.value.trim();
  const off = (b: HTMLElement, on: boolean): void => { if (on) { b.setAttribute('aria-disabled', 'true'); b.setAttribute('data-disabled', ''); } else { b.removeAttribute('aria-disabled'); b.removeAttribute('data-disabled'); } };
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
    orbWork(preview, on ? 'compute' : null);
    if (on) create.focus({ preventScroll: true });
    nameIn.readOnly = on; nameIn.toggleAttribute('data-locked', on);
    picker.el.toggleAttribute('inert', on);
    off(cancel, on); if (close) { if (on) close.setAttribute('disabled', ''); else close.removeAttribute('disabled'); }
    if (!on) check();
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
  const onCancel = (e: Event): void => { e.preventDefault(); leave(); };
  const onClick = (e: MouseEvent): void => { if (e.target === d) leave(); };
  function onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave(); return; }
    const t = e.target as HTMLElement;
    if (e.key === 'Enter' && !e.isComposing && !e.repeat && (t === nameIn || t.matches('[role="radio"]'))) { e.preventDefault(); make(); }
  }

  nameIn.addEventListener('input', () => { check(); });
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
  // HAZARD: an orb reads its eye colour's var() as it is drawn, and in a closed dialog that has no value, so it is set again once open.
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
