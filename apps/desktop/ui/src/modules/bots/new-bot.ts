/* The new-bot form (the Bots tab's own) on the kit: the kit's Dialog in its form shape, drawn in the view in place of the room (no scrim:
   the roster beside it shows the draft as you type). One view, no second stage (owner test 1, 14, the lead's design): wide, a two-column
   card as tall as its content, the look on the left (the preview, Colour and Shape over the swatch or shape grid in even rows) and the
   form on the right (Name with the dice inside, What it does, which grows, Model, then "Create bot" at its bottom right); under the
   columns a compact row of four templates (the kit's Tiles, templates) that fill the form. Narrow, one column; a short window scrolls the
   dialog inside. The bot's folder is in its settings, never here.

   Create (owner test 1, 18): the Button turns busy and the form locks; on success the view hands off to the new bot's chat (the draft row
   in the list becomes the real bot in place, and the preview travels to its row by a FLIP, about 450 ms; reduced motion, a fade), its
   composer focused; on failure the Button comes back as "Try again" with one short line under it, and the form keeps what was typed.
   Nothing is shown as made before the provider says so. The name stays as typed: the bot's id is a slug of it (data/bot-id.ts). */
import { emit } from '../../core/bus';
import { cap1, el, frag, reduced, tokenMs } from '../../core/dom';
import { setState, state } from '../../core/state';
import { reasonOf } from '../../core/reason';
import { announce, kit, oc } from '@boopis/ui';
import { data } from '../../data';
import { DRAFT_COLOR, paintOrb } from './paint';
import { lookPicker, lookWords, offeredShapes } from './look-picker';
import type { LookTab } from './look-picker';
import { rollLook } from '@boopis/ui';
import { gentleFollow, orbButton, setReact } from './orbs';
import { modelFieldHTML, openModelMenu, wireModelField } from './model-pick';
import { quietly, S } from './model';
import type { Draft } from './model';
import { markSelected, paintDraftRow } from './list';
import { closeSettings } from './settings';
import { focusConversation, openBot } from './room';
import { botNames, isRollKey } from './names';
import { checkClips } from './clips';

export const NAME_MAX = 60;

export function openNew(seed?: Partial<Draft>): void {
  S.view = 'new';
  if (state.tab !== 'bots' && !S.quiet) setState({ tab: 'bots' });   /* a background event never navigates (QA A3) */
  if (!S.room) { markSelected(); return; }
  closeSettings(true);
  S.room.hidden = true; (S.newPane as HTMLElement).hidden = false;
  if (S.groupPane) S.groupPane.hidden = true;
  if (S.newGroupPane) S.newGroupPane.hidden = true;
  buildNew(seed);
  markSelected();
  emit('hx:title', { tab: 'bots', title: 'New bot', icon: 'bots' });
}

/** the models a new bot may start on, and the person's default first: the live provider's, else the session's choices */
function modelChoices(): { models: string[]; value: string } {
  const admin = data().bots.admin;
  if (admin) { const models = [...admin.models()]; return { models, value: admin.planCreate('bot').model ?? models[0] ?? '' }; }
  const models = data().details.choices.get().map((c) => c.value);
  const g = data().details.governance.get();
  return { models, value: (g.model && models.includes(g.model) ? g.model : models[0]) ?? '' };
}

/** the preview orb's rect, kept when Create succeeds, for the hand-off's FLIP */
let handoff: { from: DOMRect; id: string } | null = null;

function buildNew(seed?: Partial<Draft>): void {
  const pane = S.newPane as HTMLElement; pane.textContent = '';
  const d: Draft = S.draft = { name: '', role: '', color: DRAFT_COLOR, shape: 'circle', tab: 'colour', ...(seed ?? {}) };
  const sugg = data().bots.catalog().suggestions.slice(0, 4);
  const choice = modelChoices();
  let model = choice.value;
  /* the kit's Dialog, in place: its title and its body; its close goes back to the bot you came from (none when there is no bot yet) */
  const dlg = kit.wire(frag(kit.html.dialog({ title: 'New bot', scrim: false, body: '', id: 'bt-new-dialog', attrs: { 'aria-modal': null, 'data-new-bot': '' } })));
  const dbody = dlg.querySelector<HTMLElement>('.k7-dialog__body') as HTMLElement;
  const close = dlg.querySelector<HTMLElement>('[data-dialog-close]');
  if (close) { close.setAttribute('aria-label', 'Close new bot'); if (!S.bots.length) close.hidden = true; close.addEventListener('click', () => { openBot(S.sel); focusConversation(); }); }

  /* calm, not lively: orb2's lively idle swings the head far enough that a narrow or pointy body loses its face (the owner's "flickers
     and flashes, depending on the shape"); calm glances, blinks and eye morphs keep the preview alive */
  const pv = orbButton({ ...d, name: 'Preview' }, 128, 'Preview of the new bot', { motion: 'calm' });
  const preview = pv.orb;
  preview.setAttribute('shadow', '');
  S.newFollow?.dispose();
  const follow = S.newFollow = gentleFollow(() => preview, 0.55);

  /* the name, as typed: the dice is a ghost IconButton inside the field at its end (owner test 1, 11), its keys in its tooltip */
  const nameF = kit.wire(frag(kit.html.field({ id: 'bt-new-name', label: 'Name', placeholder: 'Name your bot', value: d.name,
    end: kit.html.iconButton({ icon: 'dice', label: 'Roll a name', keys: 'alt+R', variant: 'ghost', attrs: { 'data-dice': '', 'aria-keyshortcuts': 'Alt+R' } }),
    attrs: { maxlength: String(NAME_MAX), autocomplete: 'off', spellcheck: 'false', 'aria-keyshortcuts': 'Alt+R', 'data-hx-focus': 'messages', 'data-new-name': '' } })));
  const nameIn = nameF.querySelector<HTMLInputElement>('input') as HTMLInputElement;
  const dice = nameF.querySelector<HTMLButtonElement>('[data-dice]') as HTMLButtonElement;
  const picker = lookPicker({
    value: d, tab: d.tab === 'shape' ? 'shape' : 'colour',
    onTab: (t: LookTab) => { d.tab = t; },
    onPick: (what, look) => {
      if (what === 'color') { d.color = look.color; apply('color'); oc(preview, 'blink'); }
      else { follow.faceOn(560); d.shape = look.shape; apply('shape'); oc(preview, 'poke', 0.5, { react: false }); }
    }
  });
  const roleF = kit.wire(frag(kit.html.field({ id: 'bt-new-role', kind: 'multiline', rows: 2, label: 'What it does', placeholder: 'Reviews pull requests before I merge', value: d.role })));
  const roleIn = roleF.querySelector<HTMLTextAreaElement>('textarea') as HTMLTextAreaElement;
  /* the model it starts on: the kit's SelectorItem with the lab's mark, the person's default chosen, no hint */
  const modelF = choice.models.length ? kit.wire(frag(kit.html.field({ id: 'bt-new-model', label: 'Model', boxed: true, control: modelFieldHTML('new-model', 'Model', model) }))) : null;
  const modelPick = modelF?.querySelector<HTMLElement>('[data-model-pick]') ?? null;
  if (modelPick) { wireModelField(modelPick, () => { openModelMenu(modelPick, { label: 'Model', models: choice.models, value: model, onPick: (v) => { model = v; } }); }); }
  const err = el('p', { class: 'k7-field__error bt-new-err', role: 'alert', hidden: true });
  const go = kit.button({ label: 'Create bot', variant: 'primary', attrs: { 'data-go': '' } }) as HTMLButtonElement;
  const goLabel = go.querySelector('.k7-btn__label') as HTMLElement;

  const look = el('div', { class: 'bt-new-look' }, [el('div', { class: 'bt-stage' }, pv), picker.el]);
  const form = el('div', { class: 'bt-new-form', 'data-edges': '' }, [nameF, roleF, ...(modelF ? [modelF] : []), el('div', { class: 'bt-new-acts' }, [err, go])]);
  const grid = el('div', { class: 'bt-new-grid' }, [look, form]);
  dbody.append(grid);
  /* the templates: a compact row of four (the kit's Tiles, templates); a press fills the form */
  let tpl: HTMLElement | null = null;
  if (sugg.length) {
    tpl = kit.tiles({ variant: 'templates', label: 'Start from a template', tiles: sugg.map((s, i) => ({ value: String(i), label: cap1(s.name), sub: s.desc, leadHTML: kit.html.avatar({ bot: { shape: s.shape, color: s.color, name: s.name }, size: 28, still: true }) })), attrs: { 'data-templates': '' } });
    tpl.addEventListener('click', (e) => {
      const r = (e.target as Element).closest<HTMLElement>('[data-value]'); if (!r || busy) return;
      const s = sugg[Number(r.dataset['value'])]; if (!s) return;
      const reshape = s.shape !== d.shape;
      Object.assign(d, { name: cap1(s.name), role: s.desc, shape: s.shape, color: s.color });
      if (reshape) follow.faceOn(560);
      nameIn.value = d.name; roleIn.value = d.role; kit.fitField(roleIn); picker.set(d); apply('all'); oc(preview, 'poke', reshape ? 0.5 : 0.9, { react: !reshape });
    });
    dbody.append(tpl);
  }
  pane.append(el('div', { class: 'bt-new-scroll ui-scroll' }, [el('div', { class: 'bt-new-col' }, dlg)]));

  function apply(what: 'color' | 'shape' | 'all'): void {
    if (what === 'color' || what === 'all') paintOrb(preview, d);
    if (what === 'shape' || what === 'all') preview.setAttribute('shape', d.shape);
    paintName(); paintDraftRow();
  }
  /* the button says "Create bot" whatever the name (owner test 1, QA): the name is in the field and on the draft row */
  function paintName(): void {
    const n = d.name.trim();
    pv.setAttribute('aria-label', n ? 'Preview of ' + n : 'Preview of the new bot');
    checkClips();
  }
  function roll(): void {
    if (busy) return;
    const name = botNames.pick({ avoid: d.name });
    d.name = name; nameIn.value = name;
    /* the look too: only the attributes that change are written, so orb2 morphs (shape, colour, eyes) as for a pick */
    const lk = rollLook({ shapes: offeredShapes(), taken: S.bots.length ? S.bots : data().bots.snapshot().bots, avoid: d });
    const reshape = lk.shape !== d.shape;
    if (reshape) follow.faceOn(560);
    d.shape = lk.shape; d.color = lk.color;
    picker.set(d); apply('color'); apply('shape');
    oc(preview, 'blink');
    announce('Name: ' + name + ', ' + lookWords(lk));
  }
  dice.addEventListener('click', () => roll());
  form.addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement;
    const r = t.getBoundingClientRect(); follow.hold(r.left + r.width / 2, r.top + r.height / 2);
    if (t === nameIn || t === roleIn) setReact(preview, 'listening');
  });
  look.addEventListener('focusin', (e) => { if (pv.contains(e.target as Node)) follow.release(); });
  form.addEventListener('focusout', () => { follow.release(); if (preview.dataset['base'] === 'listening') setReact(preview, 'idle'); });
  nameIn.addEventListener('input', () => { d.name = nameIn.value; paintName(); paintDraftRow(); });
  nameIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); create(); return; }
    if (isRollKey(e)) { e.preventDefault(); e.stopPropagation(); roll(); }
  });
  roleIn.addEventListener('input', () => { d.role = roleIn.value; });
  go.addEventListener('click', () => create());

  /* the form locks while the bot is made: its fields, the dice, the look, the templates; the Button keeps the focus */
  let busy = false;
  function lock(on: boolean): void {
    busy = on;
    kit.setBusy(go, on);
    for (const n of [nameIn, roleIn, dice, modelPick].filter((x): x is HTMLInputElement => !!x)) { if (on) n.setAttribute('disabled', ''); else n.removeAttribute('disabled'); }
    for (const n of [look, tpl].filter((x): x is HTMLElement => !!x)) n.inert = on;
    S.creating = on;
  }
  function fail(e: unknown): void {
    lock(false);
    setReact(preview, 'idle');
    goLabel.textContent = 'Try again';
    err.textContent = reasonOf(e, 'hx.bots.create');
    err.hidden = false;
    go.focus({ preventScroll: true });
  }
  function create(): void {
    if (busy) return;
    if (!d.name.trim()) { d.name = botNames.pick(); nameIn.value = d.name; paintDraftRow(); }
    err.hidden = true; goLabel.textContent = 'Create bot';
    lock(true);
    setReact(preview, 'thinking');
    const draft = { name: d.name.trim(), role: d.role, shape: d.shape, color: d.color, instructions: d.role.trim() };
    const admin = data().bots.admin;
    const made = admin ? admin.create(draft, { model: model || null }) : new Promise<{ id: string }>((ok, no) => { try { ok(data().bots.create(draft)); } catch (e) { no(e); } });
    made.then((nb) => { arrive(nb.id); }, fail);
  }
  /** the bot exists: wait for it in the roster (the provider's event, which made the draft row the real one), then hand off */
  function arrive(id: string): void {
    const t0 = performance.now();
    const ready = (): void => {
      if (S.bots.some((b) => b.id === id)) {
        lock(false); setReact(preview, 'done');
        /* the person left the form while the bot was being made (QA A3: the app moved to Bots by itself): it is selected, never opened */
        if (state.tab !== 'bots' || S.view !== 'new' || !preview.isConnected) { if (S.view === 'new') quietly(() => { openBot(id); }); else S.sel = id; return; }
        handoff = { from: preview.getBoundingClientRect(), id }; openBot(id); emit('hx:bot-select', { id, from: 'bots-new' }); travel(); return;
      }
      if (performance.now() - t0 > 15000) { fail(new Error('The bot was made but has not appeared yet.')); return; }
      window.setTimeout(ready, 50);
    };
    ready();
  }
  if (!seed) window.setTimeout(() => nameIn.focus({ preventScroll: true }), reduced() ? 0 : 60);
}

/** the hand-off (owner test 1, 18): the new bot's orb in the list (or the rail) and in the title pill comes from where the preview stood, by
    a FLIP on the real orbs (never a copy); reduced motion, a fade. The composer takes the focus */
function travel(): void {
  const h = handoff; handoff = null;
  S.composer?.focus();
  if (!h) return;
  const targets = [
    S.rows.get(h.id)?.btn.querySelector<HTMLElement>('.ui-orb'),
    document.querySelector<HTMLElement>('#hx-rail .k7-tile[data-bot="' + CSS.escape(h.id) + '"] .ui-orb'),
    document.querySelector<HTMLElement>('#hx-btn-title .ui-orb')
  ].filter((x): x is HTMLElement => !!x && x.getBoundingClientRect().width > 0);
  for (const t of targets) flipFrom(t, h.from);
}
/** play `el` from `from` to where it stands (transform and opacity only, on the compositor) */
export function flipFrom(target: HTMLElement, from: DOMRect): Animation | null {
  if (typeof target.animate !== 'function') return null;
  const to = target.getBoundingClientRect();
  if (!to.width) return null;
  if (reduced()) return target.animate([{ opacity: 0 }, { opacity: 1 }], { duration: tokenMs('--dur-dip', 160), easing: 'ease-out' });
  const dx = from.left + from.width / 2 - (to.left + to.width / 2), dy = from.top + from.height / 2 - (to.top + to.height / 2), k = from.width / to.width;
  return target.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transform: 'none' }], { duration: tokenMs('--dur-handoff', 450), easing: getComputedStyle(document.body).getPropertyValue('--ease-travel').trim() || 'ease-out' });
}
