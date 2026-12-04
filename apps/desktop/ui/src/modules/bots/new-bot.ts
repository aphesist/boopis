/* New bot (the owner, 29 November 2026, after the reference app: "too much going on"; 4 December: "there's no bot creation popup anymore ...
   i can't name it, i can't choose its shape, color, nothing"): every way into New bot opens a small popup first (new-bot-dialog.ts: the orb,
   the Name, the Look). Create makes the bot with that name and look; the popup leaves and the bot's chat opens: it greets and asks what it
   should help with on a choice card, then two more cards tailored by its own model (interview.ts); its description and instructions are
   written from the answers, by boopis, and saved as the owner's action; then it sends its first reply, a normal turn.

   - The chat is the ordinary bot chat (room.ts): its head is the bot's orb and name (a press rolls another look, with the orb's own
     morph); the composer's line holds the model alone while the interview runs. Typing in the composer at any time skips the rest: the
     message counts as the answer ("Something else" on a card asks for that card's answer in the composer instead).
   - The bot is made while the popup waits (its Create busy, its fields locked): the provider's create on the default model, then the
     roster. A failure keeps the popup with its reason and "Try again"; nothing is left half-made. Cancel makes nothing.
   - The popup's orb hands over to the chat's head by a FLIP on the head's own orb (never a copy, never drawn again); reduced motion, a dip.
   - The person named and looked at this bot, so leaving its chat before an answer keeps it (it used to be removed silently, when it was
     made without being asked for). */
import { emit } from '../../core/bus';
import { reduced, tokenMs } from '../../core/dom';
import { reasonOf } from '../../core/reason';
import { announce, DONE_HOLD_MS, kit, oc, repaintLook, rollLook } from '@boopis/ui';
import { data } from '../../data';
import { logger } from '../../core/log';
const log = logger('new-bot');
import { offeredShapes } from './look-picker';
import { botWork, livenIn, setReact } from './orbs';
import { S } from './model';
import { closeSettings } from './settings';
import { updateRow } from './list';
import { openBot, refreshPresence } from './room';
import { openNewBotDialog } from './new-bot-dialog';
import type { NewBotChoice, NewBotDialog } from './new-bot-dialog';
import { botNames } from './names';
import { modelMenuEntries } from './model-pick';
import { checkClips } from './clips';
import { fallbackSecond, fallbackThird, greeting, kickoff, NEXT_MS, Q1, template, validNext, validWritten, within, WRITE_MS } from './interview';
import type { Answer, Card, Written } from './interview';

interface Flow {
  /** the made bot's id */
  id: string;
  name: string; color: string; shape: string; model: string;
  cards: Array<{ card: Card; answer?: string }>;
  /** the card whose "Something else" was chosen: the next message is its answer */
  elseFor: number | null;
  /** a message typed instead of the cards */
  typed: string | null;
  /** waiting for the model's next card, or writing the bot's description */
  busy: 'next' | 'write' | null;
  done: boolean;
  /** the message the first turn answers: drawn by the cards above it, so not again as a bubble */
  kick: string | null;
  left: boolean;
  box: HTMLElement | null;
  /** the description and instructions, once written (tests read them) */
  written: Written | null;
}
let F: Flow | null = null;
let DLG: NewBotDialog | null = null;

/** the flow of the bot `id`, while its chat is the new bot's */
export function freshOf(id: string | null | undefined): Flow | null {
  return F && !F.left && id && id === F.id ? F : null;
}
/** whether the interview still asks: the composer's line then holds the model alone */
export const interviewing = (id: string | null | undefined): boolean => { const f = freshOf(id); return !!f && !f.done; };

/** the models a new bot may start on, and the person's default first: the live provider's, else the catalogue's */
function modelChoices(): { models: string[]; value: string } {
  const admin = data().bots.admin;
  if (admin) { const models = [...admin.models()]; return { models, value: admin.planCreate('bot').model ?? models[0] ?? '' }; }
  const models = [...data().bots.catalog().models];
  return { models, value: models[0] ?? '' };
}

/** + / New bot (and the palette, the rail, the Bots tab's empty state): the popup, with a rolled name and a look no other bot wears */
export function openNew(): void {
  if (DLG?.isOpen) return;
  closeSettings(true);
  const look = rollLook({ shapes: offeredShapes(), taken: S.bots.length ? S.bots : data().bots.snapshot().bots });
  const dlg: NewBotDialog = DLG = openNewBotDialog({
    name: botNames.pick(), look,
    onCreate: (c) => { void create(dlg, c); },
    onCancel: () => { DLG = null; }
  });
}

async function create(dlg: NewBotDialog, c: NewBotChoice): Promise<void> {
  let id: string | null = null;
  try {
    id = await make(c);
  } catch (e) {
    log.warn('a new bot could not be made', e);
    if (id) void discard(id);
    dlg.fail(reasonOf(e, 'hx.bots.create'));
    return;
  }
  const f: Flow = { id, name: c.name, color: c.color, shape: c.shape, model: modelChoices().value, cards: [{ card: Q1 }], elseFor: null, typed: null, busy: null, done: false, kick: null, left: false, box: null, written: null };
  leaveFresh();
  F = f;
  /* its chat is drawn behind the popup, its head's orb unseen until the popup's orb has flown to it */
  openBot(id);
  emit('hx:bot-select', { id, from: 'bots-new' });
  const head = S.log?.querySelector<HTMLElement>('.bt-iv-head .ui-orb') ?? null;
  if (head) head.style.opacity = '0';
  await frames(2);
  const from = dlg.rect();
  dlg.close(); DLG = null;
  if (head) { head.style.opacity = ''; flipFrom(head, from); }
  celebrate(f);
  S.composer?.focus();
}
const frames = (n: number): Promise<void> => new Promise((ok) => {
  let left = n;
  const step = (): void => { if (--left <= 0) ok(); else requestAnimationFrame(step); };
  const t = window.setTimeout(ok, 120 * n);   /* a window that does not draw (hidden, a test) never holds the hand-off */
  requestAnimationFrame(() => { window.clearTimeout(t); step(); });
});

/** the provider makes the bot and it arrives in the roster; a bot that was made and did not arrive is taken away again */
async function make(c: NewBotChoice): Promise<string> {
  const draft = { name: c.name, role: '', shape: c.shape, color: c.color, instructions: '' };
  const admin = data().bots.admin;
  const model = modelChoices().value;
  let id: string;
  if (admin) id = (await admin.create(draft, { model: model || null })).id;
  else { id = data().bots.create(draft).id; if (model) data().bots.update(id, { cfg: { model } }); }   /* the mock's create takes no model */
  const t0 = performance.now();
  while (!S.bots.some((b) => b.id === id) && performance.now() - t0 < 15000) await new Promise((ok) => window.setTimeout(ok, 50));
  if (!S.bots.some((b) => b.id === id)) { void discard(id); throw new Error('The bot was made but has not appeared yet.'); }
  return id;
}
async function discard(id: string): Promise<void> {
  const src = data().bots;
  const admin = src.admin;
  try { if (src.discard) await src.discard(id); else if (admin) await admin.remove(id, id); else src.archive(id); } catch (e) { log.warn('a new bot that was not finished was not removed', e); }
}

/* The bot shows what it is doing (the owner, 4 December 2026: "everything should be more visual so the user can actually see if something
   is indeed happening"): while the interview waits on the bot's model it thinks (the dots); while its description is written it works (the
   grid eyes and a spin); when it is made or written it is happy for a moment, then at rest. Every orb of the bot on show takes it. */
function atWork(f: Flow): void { botWork(f.id, f.busy === 'write' ? 'compute' : f.busy === 'next' ? 'thinking' : null); if (!f.busy) updateRow(f.id); }
function celebrate(f: Flow): void {
  const sel = '.ui-orb[data-bot="' + f.id + '"] > orb-avatar';
  botWork(f.id, null);
  for (const o of document.querySelectorAll<HTMLElement>(sel)) if (!o.closest('[data-iv-busy]')) setReact(o, 'happy');
  window.setTimeout(() => { for (const o of document.querySelectorAll<HTMLElement>(sel)) if (!f.busy && o.dataset['base'] === 'happy') setReact(o, 'idle'); updateRow(f.id); }, DONE_HOLD_MS);
}

/** play `target` from where `from` stood to where it stands (transform only, on the compositor): the popup's orb becomes it; reduced
    motion, a dip */
export function flipFrom(target: HTMLElement, from: DOMRect): Animation | null {
  if (typeof target.animate !== 'function') return null;
  const to = target.getBoundingClientRect();
  if (!to.width) return null;
  if (reduced()) return target.animate([{ opacity: 0 }, { opacity: 1 }], { duration: tokenMs('--dur-dip', 160), easing: 'ease-out' });
  const dx = from.left + from.width / 2 - (to.left + to.width / 2), dy = from.top + from.height / 2 - (to.top + to.height / 2), k = from.width / to.width;
  /* it flies over the greeting and the card, which come after the head in the log and would be drawn over it (seen in the app: the orb went
     behind the bubble for the first frames of its flight) */
  const lift = target.closest<HTMLElement>('.bt-iv-head') ?? target, was = { position: lift.style.position, zIndex: lift.style.zIndex };
  lift.style.position = 'relative'; lift.style.zIndex = '2';
  const a = target.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transform: 'none' }], { duration: tokenMs('--dur-handoff', 450), easing: getComputedStyle(document.body).getPropertyValue('--ease-travel').trim() || 'ease-out' });
  const down = (): void => { lift.style.position = was.position; lift.style.zIndex = was.zIndex; };
  a.addEventListener('finish', down); a.addEventListener('cancel', down);
  return a;
}

/** the person left the new bot's chat: the interview ends; the bot stays */
export function leaveFresh(next?: string | null): void {
  const f = F; if (!f || f.left) return;
  if (next !== undefined && next !== null && next === f.id) return;
  F = null;
  f.left = true;
  if (f.busy) { f.busy = null; atWork(f); }   /* its orbs stop working */
}

/* ───────── the chat's part: the head, the greeting, the cards ───────── */
const frag = (html: string): DocumentFragment => document.createRange().createContextualFragment(html);
const say = (t: string): string => kit.html.bubble({ kind: 'agent', text: t });
function head(f: Flow): string {
  const b = { id: f.id, name: f.name, color: f.color, shape: f.shape, state: 'idle', attention: null };
  return '<div class="hx-ob__head bt-iv-head"><button class="k7-reset bt-iv-orb" type="button" data-iv-roll aria-label="Roll a new look" data-tip="Roll a new look">' +
    kit.html.avatar({ bot: b as never, size: 64 }) + '</button><p class="k7-type-l hx-ob__name" data-iv-name>' + esc(f.name) + '</p></div>';
}
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c] as string);
function cardHTML(f: Flow, i: number): string {
  const c = f.cards[i] as Flow['cards'][number];
  const ack = c.card.ack ? say(c.card.ack) : '';
  if (c.answer !== undefined) return ack + kit.html.askCard({ variant: 'choices', state: 'answered', ask: c.card.ask, receipt: c.answer, attrs: { 'data-iv': String(i), 'aria-label': c.card.ask + ' ' + c.answer } });
  return ack + kit.html.askCard({ variant: 'choices', heading: true, ask: c.card.ask, choices: c.card.choices.map((x) => ({ label: x, value: x })), attrs: { 'data-iv': String(i) } });
}
/** the status while boopis works on the next card or the bot's instructions: the bot's own StatusLine */
function busyHTML(f: Flow): string {
  if (!f.busy) return '';
  const b = { id: f.id, name: f.name, color: f.color, shape: f.shape, state: 'thinking', attention: null };
  return kit.html.statusLine({ kind: 'bot', bot: b as never, phrase: f.busy === 'write' ? 'Getting ready' : 'Thinking', working: true, attrs: { 'data-iv-busy': '' } });
}

/** draw the interview into `box` in the bot's log (room.ts, its thread's first part while the flow lasts) */
export function mountInterview(box: HTMLElement, id: string): void {
  const f = freshOf(id); if (!f) return;
  f.box = box;
  box.className = 'hx-ob bt-iv';
  box.innerHTML = head(f) + say(greeting(f.name)) + f.cards.map((_, i) => cardHTML(f, i)).join('') + busyHTML(f);
  kit.wire(box); livenIn(box); checkClips();
  box.addEventListener('click', (e) => { onClick(f, e); });
}
/** the last card and what follows it, drawn again (the head and the answered cards stay as they are: their orbs are never drawn again) */
function paintTail(f: Flow): void {
  const box = f.box; if (!box || !box.isConnected) return;
  box.querySelector('[data-iv-busy]')?.remove();
  const last = f.cards.length - 1;
  for (let i = 0; i < f.cards.length; i++) {
    const was = box.querySelector<HTMLElement>('[data-iv="' + i + '"]');
    const want = cardHTML(f, i);
    if (!was) { box.append(frag(want)); continue; }
    if (i === last || f.cards[i]?.answer !== undefined) {
      const answered = f.cards[i]?.answer !== undefined;
      if (answered && was.dataset['state'] === 'answered') continue;
      const ack = was.previousElementSibling;
      const node = frag(want);
      const hadAck = !!f.cards[i]?.card.ack;
      if (hadAck && ack?.matches('[data-kit~="Bubble"]')) node.firstElementChild?.remove();   /* the acknowledgement above it stays */
      was.replaceWith(node);
    }
  }
  if (f.busy) box.append(frag(busyHTML(f)));
  kit.wire(box); livenIn(box); checkClips();
  const scroll = S.scroll; if (scroll && typeof scroll.scrollTo === 'function') scroll.scrollTo({ top: scroll.scrollHeight, behavior: reduced() ? 'auto' : 'smooth' });
}
function onClick(f: Flow, e: Event): void {
  const t = e.target as Element;
  if (t.closest('[data-iv-roll]')) { reroll(); return; }
  const ch = t.closest<HTMLElement>('.k7-ask__choice'); if (!ch || f.busy || f.done) return;
  const card = ch.closest<HTMLElement>('[data-iv]'); const i = Number(card?.dataset['iv'] ?? -1);
  if (i !== f.cards.length - 1 || f.cards[i]?.answer !== undefined) return;
  const v = ch.dataset['value'];
  if (v === undefined) {   /* "Something else": its answer is typed in the composer */
    f.elseFor = i;
    S.composer?.focus();
    announce('Type your answer');
    return;
  }
  answer(f, i, v);
}
function answer(f: Flow, i: number, text: string): void {
  const c = f.cards[i]; if (!c) return;
  c.answer = text; f.elseFor = null;
  if (i < 2) { f.busy = 'next'; paintTail(f); atWork(f); void nextCard(f, i); }
  else { f.busy = 'write'; paintTail(f); atWork(f); void finish(f); }
}
const answers = (f: Flow): Answer[] => f.cards.filter((c) => c.answer !== undefined).map((c) => ({ q: c.card.ask, a: c.answer as string }));

/** the second or third card: from the bot's model when it answers in shape within NEXT_MS, else the fixed one */
async function nextCard(f: Flow, i: number): Promise<void> {
  const id = f.id;
  const admin = data().bots.admin;
  let card: Card | null = null;
  if (admin?.interview) {
    try { card = validNext(await within(admin.interview(id, { step: 'next', name: f.name, answers: answers(f), want: i === 0 ? 'narrow' : 'style' }), NEXT_MS)); }
    catch (e) { log.info('the interview fell back to its fixed card', e); }
  }
  if (F !== f || f.typed !== null) return;
  const prev = f.cards[i]?.card as Card;
  const fixed = i === 0 ? fallbackSecond(f.cards[0]?.answer ?? '') : fallbackThird(prev);
  card ??= { ...fixed, ack: ackFor(f.cards[i]?.answer ?? '') };
  f.cards.push({ card }); f.busy = null;
  atWork(f);
  paintTail(f);
}
/** the fixed acknowledgement: the answer said back, in a word */
function ackFor(a: string): string { const t = a.replace(/\s+/g, ' ').trim(); return t.length <= 40 ? 'Got it: ' + t.charAt(0).toLowerCase() + t.slice(1) + '.' : 'Got it.'; }

/** what the composer sends while the interview runs: a card's typed answer, or the rest skipped; false when it is an ordinary message */
export function freshSend(id: string, text: string): boolean {
  const f = freshOf(id); if (!f || f.done) return false;
  const t = text.trim(); if (!t) return true;
  if (f.busy && f.busy === 'write') return true;
  if (f.elseFor !== null && !f.busy) { answer(f, f.elseFor, t); return true; }
  /* the rest is skipped: the message is the open card's answer */
  const open = f.cards[f.cards.length - 1];
  if (open && open.answer === undefined && !f.busy) open.answer = t;
  f.typed = t; f.busy = 'write';
  paintTail(f); atWork(f);
  void finish(f);
  return true;
}

/** the bot's description and instructions, written from the answers (or the template), saved as the owner's action; then its first turn */
async function finish(f: Flow): Promise<void> {
  const id = f.id;
  if (F !== f) return;
  const said = answers(f);
  if (f.typed !== null && !said.some((x) => x.a === f.typed)) said.push({ q: f.cards[f.cards.length - 1]?.card.ask ?? Q1.ask, a: f.typed });
  const admin = data().bots.admin;
  let w: Written | null = null;
  if (admin?.interview) {
    try { w = validWritten(await within(admin.interview(id, { step: 'write', name: f.name, answers: said }), WRITE_MS)); }
    catch (e) { log.info('the interview wrote its template', e); }
  }
  w ??= template(f.name, said);
  f.written = w;
  try {
    if (admin) await admin.save(id, { role: w.description, instructions: w.instructions });
    else data().bots.update(id, { role: w.description, cfg: { instructions: w.instructions } });
  } catch (e) { log.warn('the new bot’s description was not saved', e); }
  const b = S.bots.find((x) => x.id === id);
  if (b) { b.role = w.description; b.cfg.instructions = w.instructions; updateRow(id); }
  f.busy = null; f.done = true;
  celebrate(f);
  f.kick = f.typed ?? kickoff(said);
  paintTail(f);
  refreshPresence();
  data().bots.send(id, f.kick, 'bots');
}

/* ───────── the look, rolled again; the model ───────── */
/** a press on the orb (the chat's head, the details pane): another look, written in place so the orb morphs */
export function reroll(): void {
  const f = F; if (!f || f.left) return;
  const lk = rollLook({ shapes: offeredShapes(), taken: S.bots, avoid: { shape: f.shape, color: f.color } });
  const reshape = lk.shape !== f.shape;
  f.shape = lk.shape; f.color = lk.color;
  const id = f.id;
  const b = S.bots.find((x) => x.id === id);
  if (b) { b.shape = lk.shape; b.color = lk.color; data().bots.update(b.id, { look: lk }); }
  repaintLook(document, id, lk);
  for (const o of document.querySelectorAll<HTMLElement>('.ui-orb[data-bot="' + id + '"] > orb-avatar')) { if (reshape) oc(o, 'poke', 0.5, { react: false }); else oc(o, 'blink'); }
  announce('New look');
}
/** the composer's model, while the interview runs: the models a new bot may start on */
export function freshModelMenu(anchor: HTMLElement): void {
  const f = F; if (!f) return;
  const { models } = modelChoices();
  if (!models.length) return;
  kit.openMenu(anchor, { label: 'Model', variant: 'list', place: 'above', align: 'start', entries: modelMenuEntries(models, f.model),
    onSelect: (v) => { setModel(f, v); refreshPresence(); window.setTimeout(() => S.composer?.focus(), 0); } });
}
function setModel(f: Flow, v: string): void {
  f.model = v;
  const b = S.bots.find((x) => x.id === f.id);
  if (!b) return;
  b.cfg.model = v;
  const admin = data().bots.admin;
  if (admin) admin.save(b.id, { model: v }).catch((e: unknown) => { kit.notify(e instanceof Error ? e.message : 'The model was not set.'); });
  else data().bots.update(b.id, { cfg: { model: v } });
}
/** the lab's and the tests' view of the flow */
export const flowForTests = (): Readonly<Flow> | null => F;
