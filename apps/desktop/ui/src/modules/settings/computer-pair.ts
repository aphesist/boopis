/* Settings › General › A computer of yours (stories v7/bots-computer-setup 7a to 7g, 8g; ADR-0067, spec 2d): the steps on this computer,
   the lend screen on the other, and the code both show, which the people compare. The stories' own words; a line no story draws is not written here. */
import { kit } from '@boopis/ui';
import { esc } from './rows';

export type PairStep = 'wait' | 'lend' | 'code-here' | 'code-there' | 'address' | 'tailnet';

export interface PairValues {
  /** what this computer calls the other (7c's title), as found or as typed */
  name?: string;
  /** what the lent computer calls the one pairing with it (7b, 7d) */
  peer?: string;
  /** six digits */
  code?: string;
  /** 7f: what was typed */
  address?: string;
  /** 7g: the name on the tailnet to offer, when there is one */
  tailnet?: string;
  /** 7c: no code yet; "They match" waits for it */
  busy?: boolean;
  error?: string;
  /** 7b: this computer can turn waking over the network on; Docker can be put on it (the row is drawn only then) */
  wake?: boolean;
  docker?: boolean;
}

/** the design's own example of the other computer, where nothing says which one it is */
const ANOTHER = 'your work laptop';
const p = (text: string): string => '<p class="k7-type-s">' + esc(text) + '</p>';
const tint = (label: string, attrs?: Record<string, string>): string => kit.html.button({ label, variant: 'tint', size: 28, ...(attrs ? { attrs } : {}) });
const steps = (rows: { label: string; sub: string; control?: string }[]): string => kit.html.card({ rows: rows.map((r) => ({ ...r, wrap: true })) });
const field = (id: string, label: string, value: string, more: Record<string, unknown> = {}): string =>
  kit.html.field({ id: 'hx-pair-' + id, label, value, attrs: { 'data-pair': id, autocomplete: 'off', spellcheck: 'false' }, ...more });

/** "418 207" for "418207" */
export const spaced = (code: string): string => (code.length === 6 ? code.slice(0, 3) + ' ' + code.slice(3) : code);

/** the three steps of 7a and 8g */
const YOURS_STEPS = steps([{ label: 'Install boopis on it', sub: 'The same app as this one' }, { label: 'Choose Lend this computer', sub: 'In its first run, or in its Settings, General' }, { label: 'Check the code', sub: 'Both computers show the same one' }]);

/** the quiet way out of waiting: a computer of yours on another network is reached by its address, as a server is */
const WAITING = '<div style="display: grid; justify-items: center; gap: var(--sp-2); padding-block: var(--sp-3) 0;">' + kit.html.orbit({ label: 'Waiting for it on your network' }) +
  kit.html.button({ label: 'On another network?', variant: 'ghost', size: 28, attrs: { 'data-pair-other': '' } }) + '</div>';

/** the steps and the wait, as the first run's "a computer of yours" card draws them (8g) */
export const yoursSetup = (): string => YOURS_STEPS + WAITING;

const code = (v: PairValues): string => '<p class="k7-type-2xl k7-mono" style="text-align: center;">' + esc(spaced(v.code ?? '')) + '</p>';
const CHECK = (name: string): string => 'Check that ' + name + ' shows this code too.';

function byAddress(v: PairValues): string {
  const tail = !!v.tailnet;
  return p('On another network, boopis reaches it by its address, as it reaches a server. It has to be on.') +
    (tail ? kit.html.card({ rows: [{ label: v.tailnet ?? '', sub: 'On your tailnet, seen through Tailscale', wrap: true, control: tint('Use it', { 'data-pair-tailnet': '' }) }] }) : '') +
    field('name', 'Name', v.name ?? '') + field('address', 'Address', v.address ?? '', { placeholder: 'An address, or its name on your tailnet', ...(v.error ? { error: v.error } : {}) }) +
    p('Then both computers show a code. boopis on it shares its key once the codes match.');
}

/** the body of one step: the design's words as they are */
export function pairBody(step: PairStep, v: PairValues = {}): string {
  const peer = v.peer ?? ANOTHER;
  switch (step) {
    case 'wait': return p('A Mac mini, an old laptop: any computer of yours that stays on. boopis on it sets it up for you.') + YOURS_STEPS + WAITING;
    case 'lend': return p('Bots from ' + peer + ' will work here. boopis will:') + steps([{ label: 'Turn on SSH', sub: 'So ' + peer + ' can reach this computer' },
      ...(v.wake ? [{ label: 'Turn on waking over the network', sub: 'So ' + peer + ' can wake it. This computer can.' }] : []),
      ...(v.docker ? [{ label: 'Install Docker', sub: 'So each bot gets its own container', control: kit.html.switch({ label: 'Install Docker', checked: false, attrs: { 'data-pair-docker': '' } }) }] : [])]) + p('Your system will ask for your password.');
    case 'code-here': return p(CHECK('the ' + (v.name ?? ''))) + code(v);
    case 'code-there': return p(CHECK(peer)) + code(v);
    case 'address': case 'tailnet': return byAddress(step === 'tailnet' ? { ...v, tailnet: v.tailnet ?? '' } : v);
  }
}

type Action = { label: string; variant?: 'ghost' | 'primary'; disabled?: boolean; tip?: string };
const ACTIONS: Record<PairStep, Action[]> = {
  wait: [{ label: 'Cancel', variant: 'ghost' }],
  lend: [{ label: 'Not now', variant: 'ghost' }, { label: 'Yes, lend it', variant: 'primary' }],
  'code-here': [{ label: 'They don\'t match', variant: 'ghost' }, { label: 'They match', variant: 'primary' }],
  'code-there': [{ label: 'They don\'t match', variant: 'ghost' }, { label: 'They match', variant: 'primary' }],
  address: [{ label: 'Back', variant: 'ghost' }, { label: 'Connect', variant: 'primary' }],
  tailnet: [{ label: 'Back', variant: 'ghost' }, { label: 'Connect', variant: 'primary', disabled: true, tip: 'Add its address first' }]
};

/** the step's dialog markup; the lab draws it with its own ids */
export function pairDialog(step: PairStep, v: PairValues = {}, id = 'hx-pair'): string {
  const title = step === 'lend' ? 'Lend this computer' : step === 'code-here' ? 'Pair with ' + 'the ' + (v.name ?? '') + '?' : step === 'code-there' ? 'Pair with ' + (v.peer ?? ANOTHER) + '?' : 'Add a computer of yours';
  const actions = ACTIONS[step].map((a) => (v.busy && a.variant === 'primary' ? { ...a, disabled: true } : a));
  return kit.html.dialog({ title, id, scrim: false, body: pairBody(step, v), actions });
}
