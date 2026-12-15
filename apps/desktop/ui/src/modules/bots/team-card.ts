/* A team plan's card as the host tells its build (ADR-0069), for a bot's thread and the first run: each action led by its own look, the
   bots it keeps, each action's step, the report (its summary whole, a reason through reasonOf), and the plan that tried a failed one again. */
import { botState, followState, kit } from '@boopis/ui';
import type { PlanAction as Row } from '@boopis/ui';
import { reasonOf } from '../../core/reason';
import { keepDetail, sentenceFor } from '../../host/errors';
import type { Bot, PlanLook, PlanProgress, TeamPlan, TeamPlansSource } from '../../data';

type StatusTone = 'neutral' | 'owe' | 'red' | 'ok';
/** a bot a row can be led by: the team's, or one the first run shows before it is made */
export type LeadBot = Pick<Bot, 'id' | 'name' | 'shape' | 'color'>;

export const KEPT_WORDS = 'already there';
export const NOTHING_LEFT = 'Everything in this plan is there now.';
export const RETRY_LABEL = 'Hold to try again';

/* what the host told while this window was open: each action's last step (plan, then action id), and which plan tried which again */
const EV = new Map<string, Map<string, PlanProgress>>();
const SUCC = new Map<string, string>();
export function noteProgress(e: PlanProgress): void { const m = EV.get(e.hash) ?? new Map<string, PlanProgress>(); m.set(e.id, e); EV.set(e.hash, m); }
export function noteSuccessor(old: string, next: string): void { SUCC.set(old, next); }
/** listen to the host's build events for as long as the returned stop is not called; `changed` after each */
export function followBuild(plans: TeamPlansSource | undefined, changed: () => void): () => void {
  const offs = [plans?.progress?.((e) => { noteProgress(e); changed(); }), plans?.successors?.((e) => { noteSuccessor(e.retryOf, e.hash); changed(); })];
  return () => { for (const o of offs) o?.(); };
}
const successorOf = (p: TeamPlan): string | null => p.successor ?? SUCC.get(p.hash) ?? null;
/** the plans to draw: one that was tried again is drawn as the plan that tries it, in its place */
export const followed = (list: readonly TeamPlan[]): TeamPlan[] => list.filter((p) => { const s = successorOf(p); return !s || !list.some((x) => x.hash === s); });
/** the plan a chain of tries began with: the card's key, so a retry is the same card and its orbs are kept */
export function rootOf(p: TeamPlan, list: readonly TeamPlan[]): string {
  let h = p.hash, back = p.retryOf ?? null;
  for (let n = 0; back && n < 16; n++) { h = back; back = list.find((x) => x.hash === back)?.retryOf ?? null; }
  return h;
}
/** the newest plan of the chain `hash` began (a retry's successor, then its own) */
export function latestOf(hash: string, list: readonly TeamPlan[]): string {
  let h = hash;
  for (let n = 0; n < 16; n++) { const p = list.find((x) => x.hash === h); const s = (p ? successorOf(p) : SUCC.get(h)) ?? null; if (!s) break; h = s; }
  return h;
}

/** why an action did not happen, in one sentence: the catalog's sentence for its code where the host gives one; else the host's reason when
    it is a sentence a person reads, a bot's making stopped at a step ("Enabling boopis.") saying the catalog's; the raw words to Diagnostics */
function whyNot(bot: boolean, state: string | undefined, why: string, code: string | undefined): string {
  if (code) { keepDetail(code, why); return sentenceFor(code); }
  if (!bot || state !== 'failed' || !/^[A-Z][a-z]+ing\b/.test(why.trim())) return reasonOf(why, 'hx.team.action');
  keepDetail(MAKE_FAILED, why);
  return sentenceFor(MAKE_FAILED);
}
/** an action that makes a bot: its kind says so, or (a host that names no kind) an add whose target is a bot ("bot kai", or a bare name) */
const makesBot = (a: { kind?: string | undefined; mark: string; target: string }): boolean => a.kind === 'create_bot' || (!a.kind && a.mark === '+' && /^(bot\s+)?[^\s]+$/i.test(a.target.trim()));
const MAKE_FAILED = 'hx.bots.prepare_failed';
const mmss = (ms: number): string => { const s = Math.max(0, Math.round(ms / 1000)); return String(Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0'); };
const nameOf = (a: { name?: string | undefined; target: string }): string => a.name ?? a.target.replace(/^(bot|member)\s+/i, '');
const FACE: Readonly<Record<string, string>> = { making: 'working', failed: 'error' };
/** a row's 16 orb: the action's own look, else the team's bot of that name; live once this window saw the apply start */
function leadOf(name: string, look: PlanLook | undefined, bots: readonly LeadBot[], state: string | undefined, live: boolean): string {
  const b = bots.find((x) => x.name === name || x.id === name);
  if (!look && !b) return '';
  const bot = { id: b?.id ?? name, name, shape: look?.shape ?? b?.shape, color: look?.color ?? b?.color, state: FACE[state ?? ''] ?? 'idle', attention: null };
  return kit.html.avatar({ bot, size: 16, ...(live ? { live: true } : { still: true }) });
}

/** a plan's rows: its actions (with where an apply is, once one began) and then the bots it keeps */
export function planRows(p: TeamPlan, bots: readonly LeadBot[]): Row[] {
  const ev = EV.get(p.hash), live = !!ev?.size, began = p.state !== 'proposed';
  const done = new Map((p.result?.done ?? []).map((d) => [d.id, d] as const));
  const rows: Row[] = p.actions.map((a, i) => {
    const id = a.id ?? 'a' + String(i), e = ev?.get(id), d = done.get(id);
    const state = began ? e?.state ?? a.state ?? d?.state : undefined;
    const why = e?.reason ?? a.reason ?? d?.reason;
    return { mark: a.mark, target: nameOf(a), what: a.what, leadHTML: leadOf(nameOf(a), a.look, bots, state, live && !!state),
      ...(state ? { state } : {}), ...(state === 'made' && d ? { time: mmss(d.tookMs) } : {}), ...(why ? { reason: whyNot(makesBot(a), state, why, e?.code ?? a.code ?? d?.code) } : {}) };
  });
  for (const k of p.kept ?? []) rows.push({ mark: '=', target: k.name, what: KEPT_WORDS, leadHTML: leadOf(k.name, k.look, bots, undefined, false) });
  return rows;
}

/** what a card holds beyond its answers: the TeamPlan block, the line under the ask, the count at the head's end, the head's word */
export interface PlanBody { fields: string; sub: string; countdown?: string; word?: { text: string; tone?: StatusTone }; retry: boolean }
export function planBody(p: TeamPlan, bots: readonly LeadBot[], o: { permanent?: string; canRetry?: boolean } = {}): PlanBody {
  const rows = planRows(p, bots), r = p.result;
  const report = p.state === 'failed' || p.state === 'applied';
  const fields = kit.html.teamPlan({ actions: rows, ...(report ? { notes: r?.warnings ?? [] } : { problems: p.problems, notes: p.notes }), ...(o.permanent ? { permanent: o.permanent } : {}) });
  if (p.state === 'applying') {
    const all = rows.filter((x) => x.state).length, made = rows.filter((x) => x.state === 'made').length;
    return { fields, sub: p.reason, retry: false, word: { text: 'making' }, ...(all ? { countdown: String(made) + ' of ' + String(all) + ' made' } : {}) };
  }
  if (!report) return { fields, sub: p.reason, retry: false };
  const counts = r ? ([[r.made, 'made'], [r.failed, 'failed'], [r.skipped, 'skipped']] as const).filter(([n]) => n > 0).map(([n, w]) => String(n) + ' ' + w).join(' · ') : '';
  const said = r?.summary || (p.state === 'failed' ? 'The plan did not apply' + (p.report ? ': ' + p.report : '') : '');
  const word = p.state === 'applied' ? { text: 'applied', tone: 'ok' as const } : p.nothingLeft ? { text: 'nothing left' } : { text: 'failed', tone: 'red' as const };
  return { fields, sub: p.nothingLeft ? NOTHING_LEFT : said, word, retry: p.state === 'failed' && !p.nothingLeft && !!o.canRetry, ...(counts ? { countdown: counts } : {}) };
}

/** what the boopis bot says it is doing while a plan applies (O-M4's line: "Making kai"), from the host's own steps; nothing is guessed */
export function buildPhrase(p: TeamPlan): string {
  const ev = EV.get(p.hash), stateOf = (a: TeamPlan['actions'][number], i: number): string | undefined => ev?.get(a.id ?? 'a' + String(i))?.state ?? a.state;
  const a = p.actions.find((x, i) => stateOf(x, i) === 'making');
  if (!a) return p.actions.some((x, i) => stateOf(x, i) === 'made' || stateOf(x, i) === 'failed') ? 'Finishing the build' : 'Starting the build';
  const bot = a.kind === 'create_bot' || (!a.kind && a.mark === '+' && !/\s/.test(a.target));
  return (bot ? 'Making ' : a.mark === '-' ? 'Removing ' : a.mark === '~' ? 'Changing ' : 'Adding ') + nameOf(a);
}
/** after a card is drawn or patched: each row's orb takes its action's face in place (making works, made holds the done eyes, failed) */
export function followRows(root: ParentNode): void {
  for (const row of root.querySelectorAll<HTMLElement>('[data-kit-part~="PlanRow"][data-state]')) {
    const o = row.querySelector('orb-avatar');
    if (o && !o.hasAttribute('static')) followState(o, botState(FACE[row.dataset['state'] ?? ''] ?? 'idle').reaction);
  }
}
