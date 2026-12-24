import { esc } from '../core/dom';
import { iconSvg } from './model-mark';
import { signinMark } from './signin-marks';
import type { SigninBrand } from './signin-marks';

const FILES = import.meta.glob('../vendor/lab-marks/svg/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

type Source = { signin: SigninBrand | 'copilot' } | { icon: string } | { file: string };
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
function fileSvg(name: string): string | null {
  const raw = FILES['../vendor/lab-marks/svg/' + name + '.svg'];
  if (!raw) return null;
  let s = raw.replace(/<title>[\s\S]*?<\/title>/g, '').replace(/\s(width|height|style)="[^"]*"/g, '').replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
  if (s.includes(' id="')) { const k = '-lab' + String(++uid); s = s.replace(/ id="([^"]+)"/g, ' id="$1' + k + '"').replace(/url\(#([^)]+)\)/g, 'url(#$1' + k + ')'); }
  return s;
}

export const hasLabMark = (entry: string): boolean => entry in SOURCES;
export const labMarkEntries = (): string[] => Object.keys(SOURCES);

export interface LabMarkOpts {
  size?: number | undefined;
  mono?: boolean | undefined;
}
export function labMark(entry: string, o: LabMarkOpts = {}): string {
  const src = SOURCES[entry];
  if (!src) return '';
  const inner = 'signin' in src ? (o.mono && src.signin === 'claude' ? iconSvg('claude', false) : signinMark(src.signin)) : 'icon' in src ? iconSvg(src.icon, !o.mono) : fileSvg(src.file);
  if (!inner) return '';
  return '<span class="hx-lab-mark" data-lab="' + esc(entry) + '"' + (o.mono ? ' data-mono=""' : '') + ' style="--lab-mark:' + String(o.size ?? 16) + 'px" aria-hidden="true">' + inner.replace(/>\s+</g, '><').trim() + '</span>';
}
