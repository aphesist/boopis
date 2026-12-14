/* A bot asking for the person at its screen, in its chat (stories v7/bots-computer 1a to 1d): the AskCard's form with the live screen.
   Take over opens the full view in control and the card stays; "I'm done" and Skip answer the bot; answered or over, it folds to one row. */
import { icon, kit } from '@boopis/ui';
import type { AskAnswer } from '@boopis/ui';
import { frag } from '../../core/dom';
import { data } from '../../data';
import type { AskMessage } from '../../data/ask';
import type { Bot, ScreenSession } from '../../data';
import { face, label, openScreenView } from './screen';

const EVERY = 2000;
const tile = '<span class="k7-ask__tile">' + icon('computer', { size: 'm', class: 'k7-ic' }) + '</span>';
const ROW = { done: { ask: 'You handed the computer back', word: 'done' }, skipped: { ask: 'You skipped this step', word: 'skipped' }, ended: { ask: 'This step is over', word: 'done' } } as const;

/** the answers: before taking over, and while the person is in control (1d) */
export const askAnswers = (control: boolean, canTake: boolean): AskAnswer[] => control
  ? [{ label: 'Open', value: 'open', primary: true }, { label: 'I\'m done', value: 'done' }]
  : [...(canTake ? [{ label: 'Take over', value: 'take', primary: true }] : []), { label: 'I\'m done', value: 'done', ...(canTake ? {} : { primary: true }) }, { label: 'Skip', value: 'skip', keys: 'esc', outline: true, end: true }];

const folded = (m: AskMessage): HTMLElement => {
  const slot = document.createElement('div');
  const r = ROW[m.state === 'needs' ? 'ended' : m.state];
  slot.className = 'bt-cardslot bt-resolved';
  slot.append(frag(kit.html.askCard({ variant: 'form', state: 'answered', lead: tile, ask: r.ask, word: { text: r.word, ...(m.state === 'done' ? { tone: 'ok' as const } : {}) }, attrs: { 'aria-label': m.ask + ': ' + r.ask } })));
  return slot;
};

/** the card of a question that is still open, or that ended while the person has the screen: it stays until they hand it back */
export function askRow(b: Bot, m: AskMessage): HTMLElement {
  if (m.state === 'done' || m.state === 'skipped') return folded(m);
  const src = data().screen;
  const session: ScreenSession | null = src ? src.open(b.id) : null;
  if (m.state === 'ended' && !session?.control.get()) { session?.release(); return folded(m); }
  const slot = document.createElement('div');
  slot.className = 'bt-cardslot';
  let picture: string | null = null, seen = false, still = 0, over = false;
  const said = (e: unknown): void => { kit.notify(e instanceof Error && e.message ? e.message : 'The screen could not be taken'); };
  const view = (): void => { openScreenView(b, document.getElementById('hx-view-bots') ?? document.body); };
  const draw = (): void => {
    const control = session?.control.get() ?? false, shows = session?.shows.get() ?? 'off';
    if (m.state === 'ended' && !control) { over = true; slot.replaceWith(folded(m)); return; }   /* handed back: the question is over, the card folds */
    const look = shows === 'live' && picture ? { shows: 'live' as const, src: picture } : shows === 'live' ? { shows: 'connecting' as const } : face(shows);
    const card = frag(kit.html.askCard({
      variant: 'form', state: 'needs', lead: tile, who: 'Computer', ...(control ? { word: { text: 'you\'re in control' } } : {}), ask: m.ask,
      ...(session ? { fields: kit.html.screen({ ...look, label: label(b), fit: 'card', bot: b }) } : {}), answers: askAnswers(control, !!session), attrs: { 'data-wait-key': 'ask:' + m.id }
    }));
    card.addEventListener('click', (e) => {
      const chip = (e.target as Element).closest<HTMLElement>('[data-kit~="Chip"][data-value]');
      const v = chip?.dataset['value'];
      if (v === 'take') session?.takeOver().then(view, said);
      else if (v === 'open') view();
      else if (v === 'done') { if (session?.control.get()) session.handBack().catch(said); else data().bots.decide(b.id, m.id, 'approved'); }
      else if (v === 'skip') data().bots.decide(b.id, m.id, 'denied');
    });
    card.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !session?.control.get()) { e.preventDefault(); data().bots.decide(b.id, m.id, 'denied'); } });
    slot.replaceChildren(card);
    kit.wire(slot);
  };
  draw();
  if (!session) return slot;
  const offs = [session.control.subscribe(draw), session.shows.subscribe(() => { if (!slot.contains(document.activeElement)) draw(); })];
  const timer = setInterval(() => {
    seen = seen || slot.isConnected;
    if (over || (!slot.isConnected && (seen || ++still > 5))) { clearInterval(timer); for (const off of offs) off(); session.release(); return; }
    const next = session.snapshot();
    if (next !== picture && session.shows.get() === 'live') { picture = next; if (!slot.contains(document.activeElement)) draw(); }
  }, EVERY);
  return slot;
}
