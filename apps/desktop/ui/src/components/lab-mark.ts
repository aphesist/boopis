/* Lab marks: which lab a provider row, a lab's head or a setup tile is, at a glance (phase 2c; the owner on conflict 30: "Real logos,
   obviously. They should be coloured too."). One mark per catalogue entry (`apps/shared/data/providers.json` ids), the same on every
   screen that names the lab: Settings › Models' heads and the first run's tiles.

   Where each mark comes from, in this order, never a look-alike:
     1. the lab's own file in vendor/signin-marks (Claude #D97757; ChatGPT, GitHub Copilot and xAI black or white, the preset showing the
        one that reads), through `signinMark`;
     2. the model marks' set, vendor/model-icons (LobeHub; Gemini, DeepSeek, Kimi, MiniMax, Meta and Qwen in their colours, Z.ai and Ollama
        one colour), through `iconSvg`, in the file's own fills;
     3. vendor/lab-marks (LobeHub, the same set; its NOTICE), unchanged.
   A one-colour brand is drawn in the theme's ink (currentColor). Nothing is recoloured. An entry with no mark (llama.cpp, your own
   endpoint) draws nothing: the name stands alone. The mark is always aria-hidden: the lab's name sits beside it. */
import { esc } from '../core/dom';
import { iconSvg } from './model-mark';
import { signinMark } from './signin-marks';
import type { SigninBrand } from './signin-marks';

const FILES = import.meta.glob('../vendor/lab-marks/svg/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

type Source = { signin: SigninBrand | 'copilot' } | { icon: string } | { file: string };
/** The one place that names the marks: a catalogue entry's id to its source. */
const SOURCES: Readonly<Record<string, Source>> = {
  anthropic: { signin: 'claude' }, openai: { signin: 'chatgpt' }, xai: { signin: 'xai' }, 'github-copilot': { signin: 'copilot' },
  google: { icon: 'gemini' }, deepseek: { icon: 'deepseek' }, zai: { icon: 'zai' }, moonshot: { icon: 'kimi' }, minimax: { icon: 'minimax' },
  meta: { icon: 'meta' }, alibaba: { icon: 'qwen' }, ollama: { icon: 'ollama' }, 'ollama-cloud': { icon: 'ollama' },
  openrouter: { file: 'openrouter' }, 'lm-studio': { file: 'lmstudio' }, vllm: { file: 'vllm-color' }, xiaomi: { file: 'xiaomimimo' },
  stepfun: { file: 'stepfun-color' }, tencent: { file: 'tencent-color' }, nvidia: { file: 'nvidia-color' }, arcee: { file: 'arcee-color' },
  upstage: { file: 'upstage-color' }, gmi: { file: 'gmicloud' }, huggingface: { file: 'huggingface-color' }, fireworks: { file: 'fireworks-color' },
  deepinfra: { file: 'deepinfra-color' }, vercel: { file: 'vercel' }, opencode: { file: 'opencode' }, kilo: { file: 'kilocode' },
  nebius: { file: 'nebius' }, novita: { file: 'novita-color' }, nous: { file: 'nousresearch' }
};

let uid = 0;
/** a vendored file as drawn: its <title>, size and inline style left out, its gradient ids this copy's own; paths and colours as published */
function fileSvg(name: string): string | null {
  const raw = FILES['../vendor/lab-marks/svg/' + name + '.svg'];
  if (!raw) return null;
  let s = raw.replace(/<title>[\s\S]*?<\/title>/g, '').replace(/\s(width|height|style)="[^"]*"/g, '').replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
  if (s.includes(' id="')) { const k = '-lab' + String(++uid); s = s.replace(/ id="([^"]+)"/g, ' id="$1' + k + '"').replace(/url\(#([^)]+)\)/g, 'url(#$1' + k + ')'); }
  return s;
}

/** whether an entry has a mark */
export const hasLabMark = (entry: string): boolean => entry in SOURCES;
/** the entries that have a mark (tests) */
export const labMarkEntries = (): string[] => Object.keys(SOURCES);

export interface LabMarkOpts {
  /** its square, in px (16 by default) */ size?: number | undefined;
  /** one colour, in the ink around it, where a place draws every mark so (the first run's model rows, board O-P03): a black-or-white file
      as it is, the model set's one-colour variant (Claude's spark, Gemini's star), a colour-only file as published */ mono?: boolean | undefined;
}
/** a lab's mark as markup, in a box of `size`; '' for an entry with no mark */
export function labMark(entry: string, o: LabMarkOpts = {}): string {
  const src = SOURCES[entry];
  if (!src) return '';
  const inner = 'signin' in src ? (o.mono && src.signin === 'claude' ? iconSvg('claude', false) : signinMark(src.signin)) : 'icon' in src ? iconSvg(src.icon, !o.mono) : fileSvg(src.file);
  if (!inner) return '';
  /* no text between a file's tags: a head's or a tile's words are its name alone */
  return '<span class="hx-lab-mark" data-lab="' + esc(entry) + '"' + (o.mono ? ' data-mono=""' : '') + ' style="--lab-mark:' + String(o.size ?? 16) + 'px" aria-hidden="true">' + inner.replace(/>\s+</g, '><').trim() + '</span>';
}
