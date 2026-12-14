/* A bot asks for the person at its screen (spec bots-computer 2b): a `clarify` with the fixed pair of choices is the ask card.
   Any other clarify is left alone. */
import { logger } from '../../core/log';
import type { AskMessage } from '../../data/ask';
import type { GatewayClient, GatewayEvent } from '../gateway';
import { holds } from './holds';

const log = logger('bot-ask');
/* The same words as plugins/boopis/control/guide.py (CHOICES, DONE, STEER), which tests/test_control_guide.py pins. */
export const ASK_CHOICES = ['Take over', 'Skip'];
export const ANSWER_DONE = ['The person is done with your computer and handed it back.', 'Carry on.'].join(' ');   /* words for the model, one sentence each */
export const TOLD_TAKEN = ['The person is in control of your computer.', 'Your next steps will wait until they hand it back.'].join(' ');
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export interface AskDeps {
  link(botId: string): Promise<GatewayClient>;
  /** the card goes in the thread; a card that changed is drawn again */
  show(botId: string, m: AskMessage): void;
  change(botId: string, m: AskMessage): void;
  /** the engine's id for the bot's open session, and the last execution generation it said */
  session(botId: string): { gw: string; generation: number } | null;
  now(): string;
}
interface Route { bot: string; gw: string; prompt: string; generation: number; card: AskMessage }

export function createBotAsk(deps: AskDeps) {
  const routes = new Map<string, Route>();
  const waiting = (bot: string): Route[] => [...routes.values()].filter((r) => r.bot === bot && r.card.state === 'needs');
  const end = (r: Route, state: AskMessage['state']): void => { r.card = { ...r.card, state, resolvedAt: deps.now() }; deps.change(r.bot, r.card); };

  async function answer(botId: string, id: string, how: 'done' | 'skip'): Promise<void> {
    const r = routes.get(id);
    if (!r || r.bot !== botId || r.card.state !== 'needs') return;
    const link = await deps.link(botId);
    /* an empty answer is the engine's skip; "I'm done" is one fixed sentence */
    await link.requestRaw('clarify.respond', { session_id: r.gw, execution_generation: r.generation, prompt_id: r.prompt, answer: how === 'done' ? ANSWER_DONE : '' });
    end(r, how === 'done' ? 'done' : 'skipped');
  }
  /* tell the bot, in the session it is working in, at its next step */
  const tell = (bot: string, text: string): void => {
    const s = deps.session(bot);
    if (!s) return;
    void deps.link(bot).then((l) => l.requestRaw('session.steer', { session_id: s.gw, execution_generation: s.generation, text })).catch((e: unknown) => { log.debug('the bot was not told', e); });
  };
  /* the person took the screen: the bot is told once why its next steps wait (the plugin's hold says it again at each) */
  holds.on('taken', (bot) => { tell(bot, TOLD_TAKEN); });
  /* the person handed it back: every question of the bot that waits is answered; with none waiting (it timed out meanwhile) the bot is told */
  holds.on('done', (bot) => {
    const asked = waiting(bot);
    if (!asked.length) { tell(bot, ANSWER_DONE); return; }
    for (const r of asked) answer(bot, r.card.id, 'done').catch((e: unknown) => { log.warn('the question was not answered', e); });
  });

  return {
    has: (id: string): boolean => routes.has(id),
    answer,
    /** true for a clarify that is a bot asking for its screen; any other is not handled here */
    event(botId: string, ev: GatewayEvent): boolean {
      const p = (ev.payload ?? {}) as Record<string, unknown>;
      const prompt = str(p['prompt_id']), id = 'ask-' + prompt;
      if (ev.type === 'clarify.settled' || ev.type === 'clarify.cancelled') {
        const r = routes.get(id);
        if (!r) return false;
        if (r.card.state === 'needs') end(r, 'ended');
        return true;
      }
      const c = p['choices'];
      if (ev.type !== 'clarify.request' || !prompt || p['multi_select'] === true || !Array.isArray(c) || c.length !== ASK_CHOICES.length || !ASK_CHOICES.every((x, i) => c[i] === x)) return false;
      const s = deps.session(botId);
      if (!s || routes.has(id)) return !!s;
      const gen = typeof p['execution_generation'] === 'number' ? p['execution_generation'] : s.generation;
      const card: AskMessage = { kind: 'ask', id, who: botId, t: deps.now(), ask: str(p['question']), state: 'needs' };
      routes.set(id, { bot: botId, gw: s.gw, prompt, generation: gen, card });
      deps.show(botId, card);
      return true;
    },
    /** the reply is over: a question still open ended with it */
    ended(botId: string): void { for (const r of routes.values()) if (r.bot === botId && r.card.state === 'needs') end(r, 'ended'); },
    forget(botId: string): void { for (const [id, r] of routes) if (r.bot === botId) routes.delete(id); }
  };
}

