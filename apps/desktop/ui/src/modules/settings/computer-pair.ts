import { kit } from '@boopis/ui';
import { esc } from './rows';

export type PairStep = 'wait' | 'lend' | 'code-here' | 'code-there' | 'address' | 'tailnet';

export interface PairValues {
  name?: string;
  peer?: string;
  code?: string;
  address?: string;
  tailnet?: string;
  busy?: boolean;
  error?: string;
  wake?: boolean;
  docker?: boolean;
}

const ANOTHER = 'your work laptop';
const p = (text: string): string => '<p class="k7-type-s">' + esc(text) + '</p>';
const tint = (label: string, attrs?: Record<string, string>): string => kit.html.button({ label, variant: 'tint', size: 28, ...(attrs ? { attrs } : {}) });
const steps = (rows: { label: string; sub: string; control?: string }[]): string => kit.html.card({ rows: rows.map((r) => ({ ...r, wrap: true })) });
const field = (id: string, label: string, value: string, more: Record<string, unknown> = {}): string =>
  kit.html.field({ id: 'hx-pair-' + id, label, value, attrs: { 'data-pair': id, autocomplete: 'off', spellcheck: 'false' }, ...more });

export const spaced = (code: string): string => (code.length === 6 ? code.slice(0, 3) + ' ' + code.slice(3) : code);

const YOURS_STEPS = steps([{ label: 'Install boopis on it', sub: 'The same app as this one' }, { label: 'Choose Lend this computer', sub: 'In its first run, or in its Settings, General' }, { label: 'Check the code', sub: 'Both computers show the same one' }]);

const WAITING = '<div style="display: grid; justify-items: center; gap: var(--sp-2); padding-block: var(--sp-3) 0;">' + kit.html.orbit({ label: 'Waiting for it on your network' }) +
  kit.html.button({ label: 'On another network?', variant: 'ghost', size: 28, attrs: { 'data-pair-other': '' } }) + '</div>';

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

export function pairDialog(step: PairStep, v: PairValues = {}, id = 'hx-pair'): string {
  const title = step === 'lend' ? 'Lend this computer' : step === 'code-here' ? 'Pair with ' + 'the ' + (v.name ?? '') + '?' : step === 'code-there' ? 'Pair with ' + (v.peer ?? ANOTHER) + '?' : 'Add a computer of yours';
  const actions = ACTIONS[step].map((a) => (v.busy && a.variant === 'primary' ? { ...a, disabled: true } : a));
  return kit.html.dialog({ title, id, scrim: false, body: pairBody(step, v), actions });
}
