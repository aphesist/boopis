const TOOLSETS: Readonly<Record<string, string>> = {
  web: 'Search the web', browser: 'Use a browser', terminal: 'Terminal', file: 'Read and write files', code_execution: 'Run code',
  vision: 'Look at images', video: 'Look at videos', image_gen: 'Make images', video_gen: 'Make videos', x_search: 'Search X',
  tts: 'Speak', stt: 'Listen', skills: 'Skills', todo: 'Tasks', kanban: 'The board', memory: 'Memory', context_engine: 'Long conversations',
  session_search: 'Past sessions', connections: 'Sign-ins and remote connectors', clarify: 'Ask you questions', delegation: 'Hand off tasks',
  cronjob: 'Schedules', discord: 'Discord', discord_admin: 'Manage a Discord server', computer_use: 'Use the computer\'s screen',
  boopis: 'boopis\'s own tools', boopis_blanks: 'Leave a blank for you'
};
const SKILLS: Readonly<Record<string, string>> = {
  'hermes-agent': 'The engine\'s manual', 'boopis-handoffs': 'Hand work to other bots', 'sdlc-review': 'Review finished work',
  'grounded-citations': 'Facts with their sources', 'blocked-page-recovery': 'Pages that refuse to load'
};
const ENGINE = /\bhermes(?:[\s_-]+agent)?\b/gi;
const spoken = (s: string): string => {
  const t = s.replace(/^[^\p{L}\p{N}]+/u, '').replace(ENGINE, 'the engine').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};
export const toolsetWords = (name: string, label?: string): string => TOOLSETS[name] ?? (spoken(label || name) || 'A tool');
export const skillWords = (name: string, label?: string): string => SKILLS[name] ?? (spoken(label || name) || 'A skill');
