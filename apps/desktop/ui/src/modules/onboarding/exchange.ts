/* The boopis bot's first-run chat (bots.ts): the exchange asked now as kit markup, and each one answered as the thread keeps it, its card
   collapsed to the answer given (the owner, 15 December: a chat keeps what was said). */
import { kit } from '@boopis/ui';
import type { Tile } from '@boopis/ui';
import { data } from '../../data';
import type { OnboardingSource } from '../../data';
import { ledger, savedAnswers } from './ledger';
import { refreshPlanTitle, resumeReceipts } from './ledger-pages';
import { kindTiles, laterRow, otherCard, setupCard } from './place';
import { botsClock, EXAMPLES, GOALS, hhmm, S, say, you, type Past, type Said } from './chat-state';
import { builtExchange, builtLine, connectorCard, teamExchange } from './team-step';
import { setupLine } from './setup-line';

/* an example bot: at rest at the home angle, or alive where it moves (O-M3's wake, O-M7's free bots and their flight) */
const orbOf = (b: { id: string; color: string; shape: string }, size: number, live = false): string => kit.html.avatar({ bot: { id: b.id, name: b.id, color: b.color, shape: b.shape, state: 'idle', attention: null } as never, size, ...(live ? {} : { still: true }) });
/** the head of the bot's chat where the first run starts (O-B01, O01's morph lands here): its orb at 64, alive, its name, what it is */
function head(): string {
  return '<div class="hx-ob__head">' + kit.html.avatar({ bot: { id: 'boopis', name: 'boopis', state: 'idle', attention: null } as never, size: 64, ink: true }) +
    '<p class="k7-type-l hx-ob__name">boopis</p><p class="k7-type-xs hx-ob__what">Your main bot. It makes and runs the others.</p></div>';
}

/** the thread's head and its time line, over the greeting: drawn once, the first exchange's */
const headTime = (t: string): string => head() + kit.html.timeSeparator({ text: 'Today ' + t });
/** the boopis bot's greeting (O-B01): its two lines */
const greeting = (c: Said): string => c.say('Hi again. Same eyes, now with a body.') + c.say('I’m the boopis bot. I make your bots, hand them work, and tell you what it cost. Shall we build your team?');
/** the exchange asked now, as kit markup; what it says is kept in `c` for the thread once it is answered */
export async function exchange(src: OnboardingSource, c: Said, redraw: () => void): Promise<string> {
  const first = !S.past.length;
  const time = first ? headTime(hhmm(botsClock.now())) : '';
  switch (S.step) {
    case 'greet':
      if (S.resume === 'later') return time + c.say('Whenever you’re ready.');
      if (S.resume) { await refreshPlanTitle(savedAnswers()); return time + resumeReceipts(savedAnswers()) + kit.html.askCard({ variant: 'choices', heading: true, ask: 'Pick up where we left off?', something: false, choices: [{ label: 'Pick up', value: 'pickup' }, { label: 'Start again', value: 'again' }, { label: 'Finish later', value: 'later' }], attrs: { 'data-ob': 'resume' } }); }
      if (S.back) return '<div class="hx-ob__head">' + kit.html.avatar({ variant: 'logomark', label: 'boopis' }) + '<p class="k7-type-l hx-ob__name">boopis</p><p class="k7-type-xs hx-ob__what">Back for your bots? One moment.</p></div>';
      c.ask = 'Build your team now?';
      if (S.later) return time + greeting(c) + answered({ step: 'greet', you: '', lines: [], ask: c.ask, receipt: 'Later' }, 0) + say('Whenever you’re ready.');
      return time + greeting(c) +
        kit.html.askCard({ variant: 'choices', heading: true, ask: c.ask, something: false, choices: [{ label: 'Yes, let’s go', hint: 'about two minutes', value: 'yes' }, { label: 'Tell me what bots are first', value: 'what' }, { label: 'Later', hint: 'I’ll be here, in Bots', value: 'later' }], attrs: { 'data-ob': 'greet' } });
    case 'what':
      c.ask = 'Three bots I could make';
      return time + you(S.you) + c.say('A bot is a teammate with one job. It works on its own computer, on its own time, and asks you before anything your rules name.') + c.say('Here are three I could make for you:') +
        kit.html.tiles({ variant: 'bots', label: c.ask, tiles: EXAMPLES.map((b): Tile => ({ label: b.job, value: b.id, leadHTML: orbOf(b, 40, true) })), action: { label: 'Got it', value: 'got' }, note: 'Yours get their own jobs next', attrs: { 'data-ob': 'what' } });
    case 'goals': {
      const free = GOALS.filter((g) => g.bot && !S.goals.includes(g.label)).map((g) => orbOf(g.bot as { id: string; color: string; shape: string }, 24, true)).join('');
      c.ask = 'What your bots work on first';
      return time + you(S.you) + c.say('So what should your bots work on first?') +
        kit.html.tiles({ label: c.ask, head: 'Pick up to three. Each pick gets a bot.', headEndHTML: free, max: 3, action: { label: 'Next', on: S.goals.length > 0, value: 'next' },
          tiles: GOALS.map((g): Tile => ({ label: g.label, value: g.label, icon: g.icon, chosen: S.goals.includes(g.label), ...(g.bot ? { colour: g.bot.color, leadHTML: orbOf(g.bot, 24, true) } : {}) })), attrs: { 'data-ob': 'goals' } });
    }
    case 'place': {
      S.places = await src.places();
      const box = data().places?.list.get().find((p) => p.kind === 'container');
      const lead = time + you(S.you) + c.say('Good picks. Your bots need a computer to work on. Where should it be?');
      c.ask = 'Where should your bots work?';
      /* the three places as equals and Later; a pick opens its setup under the tiles (stories 8a to 8g) */
      if (data().places) return lead + '<div data-ob="place" style="display: flex; flex-direction: column; gap: var(--sp-3); width: 100%;">' + kindTiles(S.kind ?? undefined) +
        (S.kind === 'here' && box ? setupCard(box) : S.kind === 'server' || S.kind === 'yours' ? otherCard(S.kind) : laterRow) + '</div>';
      return lead +
        kit.html.askCard({ variant: 'choices', heading: true, ask: c.ask, something: false, foot: 'Change it any time in Settings, Bots.', choices: S.places.map((p) => ({ label: p.label, hint: p.hint, value: p.id })), attrs: { 'data-ob': 'place' } });
    }
    case 'name': {
      S.names = await src.names();
      const p = src.setup.get();
      const choices = [...(S.names.full ? [{ label: S.names.full, hint: 'your name on this computer', value: 'full' }] : []), ...(S.names.login ? [{ label: S.names.login, hint: 'your login name', value: 'login' }] : []),
        { label: 'Something else', value: 'else' }, { label: 'Don’t use a name', value: 'none' }];
      c.ask = 'What should I call you?';
      return time + you(S.you) + (p ? c.say('Setting it up in the background; I’ll tell you when it’s ready.') + setupLine(p) : '') + c.say(p ? 'While it does, what should I call you?' : 'What should I call you?') +
        kit.html.askCard({ variant: 'choices', heading: true, ask: c.ask, something: false, foot: 'Your bots use it too. Change it in Settings, Bots.', choices, attrs: { 'data-ob': 'name' } });
    }
    case 'team': return time + await teamExchange(src, c, redraw);
    case 'built': return time + await builtExchange(c);
    case 'reach':
      c.ask = 'Keeping up without this window';
      return time + you(S.you) + c.say('You don’t need this window open to keep up with your bots.') +
        kit.html.askCard({ variant: 'form', state: 'asked', who: c.ask, lead: kit.html.avatar({ variant: 'logomark', label: 'boopis' }), word: { text: '' }, ask: '',
          fields: kit.html.card({ variant: 'settings', rows: [{ label: 'The dock, in Sessions', sub: 'Your bots under the composer while you work in a session.', control: kit.html.button({ label: 'Show me', variant: 'ghost', size: 28, attrs: { 'data-ob-act': 'dock' } }) }] }),
          answers: [{ label: 'Done with this', primary: true, value: 'done' }, { label: 'Skip', value: 'skip', end: true, ghost: true }], attrs: { 'data-ob': 'reach' } });
  }
}
const logomark = (): string => kit.html.avatar({ variant: 'logomark', label: 'boopis' });
/** a card once it is answered: one row, its question and the answer given (as a bot's chat shows an answered card); never a control */
function answered(p: Past, i: number): string {
  if (!p.ask) return '';
  return kit.html.askCard({ variant: p.plan ? 'form' : 'choices', state: 'answered', ask: p.ask, ...(p.receipt ? { receipt: p.receipt } : {}), ...(p.plan ? { lead: logomark() } : {}), attrs: { 'data-ob-past': p.step, 'data-key': 'past-' + String(i) } });
}
/** an exchange that was answered, as the thread keeps it */
export function pastHTML(p: Past, i: number): string {
  const top = i === 0 && p.step === 'greet' ? headTime(p.t ?? hhmm(botsClock.now())) : '';
  const note = p.note ? kit.html.systemLine({ icon: 'check', text: p.note }) : '';
  if (p.step === 'team') return you(p.you) + (p.lines[0] ? say(p.lines[0]) : '') + answered(p, i) + (p.connector ? connectorCard(null, p.connector) : '') + note;
  return top + you(p.you) + (p.sys ? builtLine(p.sys, ledger().bots === 'done' ? p.hash : undefined) : '') + p.lines.map(say).join('') + answered(p, i) + note;
}
