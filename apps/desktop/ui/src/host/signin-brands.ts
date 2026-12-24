import type { SigninBrand } from '@boopis/ui';

const BRAND_OF: Readonly<Record<string, SigninBrand>> = {
  'openai.signin': 'chatgpt',
  'github-copilot.signin': 'github',
  'xai.signin': 'xai',
  'anthropic.signin': 'claude'
};

export const brandOf = (wayId: string): SigninBrand | null => BRAND_OF[wayId] ?? null;
