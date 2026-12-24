import chatgptBlack from '../vendor/signin-marks/chatgpt-logo-black.svg?raw';
import chatgptWhite from '../vendor/signin-marks/chatgpt-logo-white.svg?raw';
import githubBlack from '../vendor/signin-marks/github-invertocat-black.svg?raw';
import githubWhite from '../vendor/signin-marks/github-invertocat-white.svg?raw';
import copilotBlack from '../vendor/signin-marks/github-copilot-icon-black.svg?raw';
import copilotWhite from '../vendor/signin-marks/github-copilot-icon-white.svg?raw';
import claudeLogo from '../vendor/signin-marks/claude-logo.svg?raw';
import xaiLogo from '../vendor/signin-marks/xai-logo.svg?raw';
import { button } from './v7/button/button';

export type SigninBrand = 'chatgpt' | 'github' | 'claude' | 'xai';
export const SIGNIN_BRANDS: readonly SigninBrand[] = ['chatgpt', 'github', 'claude', 'xai'];
const plain = (svg: string, crop?: string): string => {
  let out = svg.replace(/<\?xml[^>]*\?>|<!--[\s\S]*?-->/g, '').replace(/<defs>[\s\S]*?<\/defs>/g, '').replace(/\s(clip-path|id|style|x|y|preserveAspectRatio|overflow|xml:space|enable-background)="[^"]*"/g, '')
    .replace(/\swidth="[\d.]+(px)?"/, '').replace(/\sheight="[\d.]+(px)?"/, '').replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
  if (crop) out = out.replace(/viewBox="[^"]*"/, `viewBox="${crop}"`);
  return out;
};
const XAI_CROP = '201.61 56.91 438.67 481.45';
const xai = (colour: 'black' | 'white'): string => plain(xaiLogo, XAI_CROP).replace('<svg ', `<svg fill="${colour}" `);

type Mark = { black: string; white: string } | { colour: string };
const MARKS: Readonly<Record<SigninBrand | 'copilot', Mark>> = {
  chatgpt: { black: plain(chatgptBlack), white: plain(chatgptWhite) },
  github: { black: plain(githubBlack), white: plain(githubWhite) },
  copilot: { black: plain(copilotBlack), white: plain(copilotWhite) },
  claude: { colour: plain(claudeLogo) },
  xai: { black: xai('black'), white: xai('white') }
};
const NAMES: Readonly<Record<SigninBrand, string>> = { chatgpt: 'ChatGPT', github: 'GitHub', claude: 'Claude', xai: 'xAI' };
export const markOf = (key: SigninBrand | 'copilot'): Mark => MARKS[key];

export interface SigninButtonOpts {
  brand: SigninBrand;
  verb?: string | undefined;
  size?: 36 | 28 | undefined; variant?: 'secondary' | 'tint' | undefined;
  disabled?: boolean | undefined;
  attrs?: Record<string, string | null | undefined> | undefined;
}

export const signinLabel = (brand: SigninBrand, verb = 'Sign in'): string => `${verb} with ${NAMES[brand]}`;

export function signinMark(key: SigninBrand | 'copilot'): string {
  const m = MARKS[key];
  if ('colour' in m) return `<span class="hx-sso__ink" data-ink="colour">${m.colour}</span>`;
  return `<span class="hx-sso__ink" data-ink="black">${m.black}</span><span class="hx-sso__ink" data-ink="white">${m.white}</span>`;
}

export const signinLogo = (key: SigninBrand | 'copilot'): string => `<span class="hx-sso__logo" aria-hidden="true">${signinMark(key)}</span>`;

export function signinButton(o: SigninButtonOpts): string {
  return button({ label: signinLabel(o.brand, o.verb), variant: o.variant ?? 'secondary', size: o.size ?? 36, leadHTML: signinLogo(o.brand), disabled: !!o.disabled, attrs: { 'data-brand': o.brand, ...(o.attrs ?? {}) } });
}
