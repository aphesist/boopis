/* New bot (the owner, 29 November 2026, after the reference app: "too much going on", "make it more like" it): no form. + makes the bot at
   once, with a rolled name and a random look, and opens its chat; the bot greets and asks what it should help with on a choice card, then
   two more cards tailored by its own model (interview.ts); its description and instructions are written from the answers, by boopis, and
   saved as the owner's action; then it sends its first reply, a normal turn.

   - The chat is the ordinary bot chat (room.ts): its head is the bot's orb and name (a press rolls another look, with the orb's own
     morph); the composer's line holds the model alone while the interview runs. Typing in the composer at any time skips the rest: the
     message counts as the answer ("Something else" on a card asks for that card's answer in the composer instead).
   - The bot is made as the chat opens (the provider's create, on the model picked, the default first). Until it exists the chat shows a
     stand-in of it (`S.fresh`, id `NEW`) and the sidebar its draft row; the made bot takes both over in place (no second row, no orb
     drawn again).
   - Left before any answer or message (another bot, a group, another tab, another New bot), it is removed silently: no row, no draft. */
import { emit } from '../../core/bus';
import { reduced } from '../../core/dom';
import { setState, state } from '../../core/state';
import { announce, kit, oc, paintLook, repaintLook, rollLook } from '@boopis/ui';
import { data } from '../../data';
import type { Bot } from '../../data';
import { logger } from '../../core/log';
const log = logger('new-bot');
import { offeredShapes } from './look-picker';
import { livenIn } from './orbs';
import { S } from './model';
import { markSelected, paintDraftRow, updateRow } from './list';
import { closeSettings } from './settings';
import { adoptThread, forgetThread, openBot, refreshPresence } from './room';
import { botNames } from './names';
import { modelMenuEntries } from './model-pick';
import { checkClips } from './clips';
import { fallbackSecond, fallbackThird, greeting, kickoff, NEXT_MS, Q1, template, validNext, validWritten, within, WRITE_MS } from './interview';
import type { Answer, Card, Written } from './interview';

/** the stand-in's id while the bot is being made */
export const NEW = '__new';

interface Flow {
  /** the made bot's id, null until it exists */
  id: string | null;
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
  /** the profile the provider will make it as, known before it exists: a bot left untouched while it is still being made is discarded by it */
  planned: string | null;
  /** its discard was asked for already (left before it existed) */
  discarded: boolean;
  made: Promise<string | null>;
  box: HTMLElement | null;
  /** the description and instructions, once written (tests read them) */
  written: Written | null;
}
let F: Flow | null = null;

/** the flow of the bot `id` (the stand-in's or the made bot's), while its chat is the new bot's */
export function freshOf(id: string | null | undefined): Flow | null {
  return F && !F.left && id && (id === NEW ? !F.id : id === F.id) ? F : null;
}
/** whether the interview still asks: the composer's line then holds the model alone */
export const interviewing = (id: string | null | undefined): boolean => { const f = freshOf(id); return !!f && !f.done; };
const touched = (f: Flow): boolean => f.typed !== null || f.cards.some((c) => c.answer !== undefined);

/** the models a new bot may start on, and the person's default first: the live provider's, else the catalogue's */
function modelChoices(): { models: string[]; value: string } {
  const admin = data().bots.admin;
  if (admin) { const models = [...admin.models()]; return { models, value: admin.planCreate('bot').model ?? models[0] ?? '' }; }
  const models = [...data().bots.catalog().models];
  return { models, value: models[0] ?? '' };
}
function standIn(f: Flow): Bot {
  return { id: NEW, name: f.name, role: '', shape: f.shape, color: f.color, state: 'idle', attention: null, paused: false, activity: '', spent: '', last: null, ideas: [],
    cfg: { instructions: '', gov: 'ungoverned', model: f.model, cap: '', cron: '', channels: { app: true }, approvals: {}, workspace: 'worktree' } };
}

/** + / New bot: a bot made now, its chat open */
export function openNew(): void {
  leaveFresh();
  closeSettings(true);
  const name = botNames.pick();
  const look = rollLook({ shapes: offeredShapes(), taken: S.bots.length ? S.bots : data().bots.snapshot().bots });
  const choice = modelChoices();
  const f: Flow = F = { id: null, name, color: look.color, shape: look.shape, model: choice.value, cards: [{ card: Q1 }], elseFor: null, typed: null, busy: null, done: false, kick: null, left: false, planned: data().bots.admin?.planCreate(name).profile ?? null, discarded: false, made: Promise.resolve(null), box: null, written: null };
  S.fresh = standIn(f);
  S.draft = { name, role: '', color: f.color, shape: f.shape, tab: 'colour' };
  S.creating = true;
  if (state.tab !== 'bots' && !S.quiet) setState({ tab: 'bots' });
  forgetThread(NEW);   /* another new bot's stand-in may have drawn the log under the same id */
  openBot(NEW);
  f.made = make(f);
  window.setTimeout(() => { if (F === f && !f.left) S.composer?.focus(); }, reduced() ? 0 : 60);
}

/** the provider makes the bot; it arrives as `bot-created`, which takes the draft row over in place (list.ts `adoptDraftRow`) */
async function make(f: Flow): Promise<string | null> {
  const draft = { name: f.name, role: '', shape: f.shape, color: f.color, instructions: '' };
  const admin = data().bots.admin;
  let id: string;
  try {
    if (admin) id = (await admin.create(draft, { model: f.model || null })).id;
    else { id = data().bots.create(draft).id; if (f.model) data().bots.update(id, { cfg: { model: f.model } }); }   /* the mock's create takes no model */
  } catch (e) {
    log.warn('a new bot could not be made', e);
    if (F === f) failMake(f, e);
    return null;
  }
  const t0 = performance.now();
  while (!S.bots.some((b) => b.id === id) && performance.now() - t0 < 15000) await new Promise((ok) => window.setTimeout(ok, 50));
  if (!F || F === f) { S.creating = false; S.draft = null; }   /* a newer flow's draft is its own */
  if (f.left) { if (!f.discarded) void discard(id); return null; }
  /* answered, then left (another tab, another New bot) before it arrived: the bot stays, and takes its look and name quietly */
  if (F !== f) { keepLeft(f, id); return id; }
  adopt(f, id);
  return id;
}
function keepLeft(f: Flow, id: string): void {
  f.id = id;
  const b = S.bots.find((x) => x.id === id);
  if (b && (b.color !== f.color || b.shape !== f.shape)) { b.color = f.color; b.shape = f.shape; data().bots.update(id, { look: { color: f.color, shape: f.shape } }); }
  if (b && b.name !== f.name) b.name = f.name;
  if (b) updateRow(id);
}
/** the made bot takes the stand-in's place: the chat, the row, the pill; its look is the one shown now (rolled again meanwhile, maybe) */
function adopt(f: Flow, id: string): void {
  f.id = id;
  const b = S.bots.find((x) => x.id === id);
  if (b && (b.color !== f.color || b.shape !== f.shape)) { b.color = f.color; b.shape = f.shape; data().bots.update(id, { look: { color: f.color, shape: f.shape } }); }
  if (b && b.name !== f.name) b.name = f.name;
  if (b && f.model !== modelChoices().value) setModel(f, f.model);
  if (S.sel === NEW) { S.sel = id; adoptThread(NEW, id); }
  S.fresh = null;
  f.box?.querySelectorAll('.ui-orb[data-bot="' + NEW + '"]').forEach((o) => { o.setAttribute('data-bot', id); });
  markSelected();
  if (b) updateRow(id);
  if (S.view === 'bot' && S.sel === id && state.tab === 'bots') { emit('hx:title', { tab: 'bots', title: f.name, bot: id }); emit('hx:bot-select', { id, from: 'bots-new' }); }
  refreshPresence();
}
function failMake(f: Flow, e: unknown): void {
  S.creating = false; S.draft = null;
  markSelected();
  f.done = true;
  const why = e instanceof Error && e.message ? e.message : 'The bot could not be made.';
  if (f.box) { f.box.append(frag(kit.html.systemLine({ text: why.length > 90 ? 'The bot could not be made.' : why, action: 'Try again', attrs: { 'data-iv-retry': '' } }))); }
}
const frag = (html: string): DocumentFragment => document.createRange().createContextualFragment(html);
async function discard(id: string): Promise<void> {
  const src = data().bots;
  const admin = src.admin;
  try { if (src.discard) await src.discard(id); else if (admin) await admin.remove(id, id); else src.archive(id); } catch (e) { log.warn('a new bot left unused was not removed', e); }
}

/** the person left the new bot's chat: an untouched bot goes, silently; one that was answered stays */
export function leaveFresh(next?: string | null): void {
  const f = F; if (!f || f.left) return;
  if (next !== undefined && next !== null && (next === NEW || next === f.id)) return;
  F = null;
  if (touched(f)) return;
  f.left = true;
  S.fresh = null;
  if (S.creating) { S.creating = false; S.draft = null; markSelected(); }
  if (f.id) void discard(f.id);
  /* still being made: its row and orb may already be there (the roster sees the profile first); the provider takes them away now and
     deletes the bot as soon as it exists */
  else if (f.planned) { f.discarded = true; void discard(f.planned); }
}

/* ───────── the chat's part: the head, the greeting, the cards ───────── */
const say = (t: string): string => kit.html.bubble({ kind: 'agent', text: t });
function head(f: Flow): string {
  const b = { id: f.id ?? NEW, name: f.name, color: f.color, shape: f.shape, state: 'idle', attention: null };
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
  const b = { id: f.id ?? NEW, name: f.name, color: f.color, shape: f.shape, state: 'thinking', attention: null };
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
  if (t.closest('[data-iv-retry]')) { openNew(); return; }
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
  if (i < 2) { f.busy = 'next'; paintTail(f); void nextCard(f, i); }
  else { f.busy = 'write'; paintTail(f); void finish(f); }
}
const answers = (f: Flow): Answer[] => f.cards.filter((c) => c.answer !== undefined).map((c) => ({ q: c.card.ask, a: c.answer as string }));

/** the second or third card: from the bot's model when it answers in shape within NEXT_MS, else the fixed one */
async function nextCard(f: Flow, i: number): Promise<void> {
  const id = await f.made;
  const admin = data().bots.admin;
  let card: Card | null = null;
  if (id && admin?.interview) {
    try { card = validNext(await within(admin.interview(id, { step: 'next', name: f.name, answers: answers(f), want: i === 0 ? 'narrow' : 'style' }), NEXT_MS)); }
    catch (e) { log.info('the interview fell back to its fixed card', e); }
  }
  if (F !== f || f.typed !== null) return;
  const prev = f.cards[i]?.card as Card;
  const fixed = i === 0 ? fallbackSecond(f.cards[0]?.answer ?? '') : fallbackThird(prev);
  card ??= { ...fixed, ack: ackFor(f.cards[i]?.answer ?? '') };
  f.cards.push({ card }); f.busy = null;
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
  paintTail(f);
  void finish(f);
  return true;
}

/** the bot's description and instructions, written from the answers (or the template), saved as the owner's action; then its first turn */
async function finish(f: Flow): Promise<void> {
  const id = await f.made;
  if (!id || F !== f) return;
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
  const id = f.id ?? NEW;
  if (S.fresh) { S.fresh.shape = lk.shape; S.fresh.color = lk.color; }
  if (S.draft) { S.draft.shape = lk.shape; S.draft.color = lk.color; paintDraftRow(); }
  const b = f.id ? S.bots.find((x) => x.id === f.id) : undefined;
  if (b) { b.shape = lk.shape; b.color = lk.color; data().bots.update(b.id, { look: lk }); }
  repaintLook(document, id, lk);
  for (const o of document.querySelectorAll<HTMLElement>('.ui-orb[data-bot="' + id + '"] > orb-avatar')) { if (reshape) oc(o, 'poke', 0.5, { react: false }); else oc(o, 'blink'); }
  const pill = document.querySelector<HTMLElement>('#hx-btn-title orb-avatar');
  if (pill && !f.id) paintLook(pill, lk);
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
  if (S.fresh) S.fresh.cfg.model = v;
  const b = f.id ? S.bots.find((x) => x.id === f.id) : undefined;
  if (!b) return;
  b.cfg.model = v;
  const admin = data().bots.admin;
  if (admin) admin.save(b.id, { model: v }).catch((e: unknown) => { kit.notify(e instanceof Error ? e.message : 'The model was not set.'); });
  else data().bots.update(b.id, { cfg: { model: v } });
}
/** the lab's and the tests' view of the flow */
export const flowForTests = (): Readonly<Flow> | null => F;
