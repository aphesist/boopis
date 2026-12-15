/* The copy check (docs/kit/RULES.md section 7, the owner's rule for every word the app shows): reads the UI's source, the host's error
   catalog and the providers catalogue, no browser. A string counts as copy when it fills a slot a person reads: a kit prop or a key
   named for one (hint, sub, lede, desc, note, foot, tip, placeholder, text, title, label, why, effect, ...), an `aria-label`,
   `data-tip`, `placeholder` or `title` attribute in markup, a page note's text, a notice, toast, announcement or thrown error, or a
   constant named for one (`*_HINT`, `*_TIP`, `*_NOTE`, `*_WORDS`, ...). It fails on
     copy.sentences   more than one sentence
     copy.words       more than 12 words in a hint, lede, note or notice
     copy.so          " so " joining clauses ("X, so Y": how boopis decided)
     copy.colons      chained colons ("A: b: c"), or a label followed by a clause ("Talk: set up a voice model first")
     copy.parens      parentheses in a hint, lede, note or notice
     copy.env         the user's environment named (a desktop, a window manager, a keyring program, a display server, the web view)
                      outside Settings › Diagnostics and its report
   Board-drawn words and legal or safety text that must keep more are in ALLOW, each with its reason; nothing else is skipped.
   `node tests/copy/copy-check.mjs` prints the findings and exits 1 when there are any; `src/copy.test.ts` runs it in `pnpm test`. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const UI_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const REPO = join(UI_ROOT, '..', '..', '..');
const SRC = join(UI_ROOT, 'src');

/* generated, vendored, sample content, the lab, and words for a model (the new-bot interview's prompts): not the app's words */
const SKIP = [/^vendor\//, /^host\/bindings\.ts$/, /\.d\.ts$/, /\.test\.ts$/, /\.stories\.ts$/, /^lab\//, /^host\/fixtures\//, /^data\/mock-data\.ts$/, /^data\/mock-store\.ts$/, /^data\/mock-groups\.ts$/, /^data\/mock-provider\.ts$/, /^modules\/bots\/interview\.ts$/];
/* Settings › Diagnostics and the renderer report it copies: the one place the environment is named */
const DIAGNOSTICS = [/^modules\/settings\/diagnostics\.ts$/, /^modules\/settings\/host\.ts$/, /^host\/renderer\.ts$/];
/* the renderer report itself: technical lines a person copies into a bug report, checked by nothing here */
const REPORT = [/^host\/renderer\.ts$/];

/* Each entry is a whole string the rules would refuse, kept on purpose. `why` is the reason, reviewed with the owner's rule. */
export const ALLOW = [
  { text: 'A minute of setup here, then sessions, then your bots. I’ll walk you through it.', why: 'board O-P01 draws this lede word for word' },
  { text: 'Finish signing in in your browser. This page moves on by itself when it’s done.', why: 'board O-P05 draws this lede word for word' },
  { text: 'Reads with the cheapest model you have. Each read is on the ledger.', why: 'board O-S02 draws this lede (the board names the model)' },
  { text: 'I read what you write before you send it, and mark what I’d otherwise ask you later. Open a mark to answer it.', why: 'board O-S01 draws this lede word for word' },
  { text: 'Recorded example. Connect a model and boopis reads your own drafts.', why: 'board O-S01 draws this notice word for word' },
  { text: 'Pick up to three. Each pick gets a bot.', why: 'board O-B02 draws this head word for word' },
  { text: 'A session works in one project folder. Nothing in it changes until you say so.', why: 'board O-S01 (round 3, ob3-screens.js) draws this line word for word' },
  { text: 'I found these on this computer, so you only need to confirm.', why: 'board O-P03 draws this lede word for word' },
  { text: 'Use a plan you already pay for, or a key. Nothing is signed in on this computer yet.', why: 'board O-P03 draws this lede word for word' },
  { text: 'I found X here, but it isn’t signed in. Sign in once in a terminal, then check again.', why: 'board O-P06 draws this lede, with the program\'s name' },
  { text: 'boopis needs a model to think with. Sign in once and every session can use it.', why: 'board S-new (sessionnew) draws this line word for word' },
  { text: 'Your bots use it too. Change it in Settings, Bots.', why: 'board O-B03 draws this foot word for word' },
  { text: 'Nothing asks. Every write is still recorded.', why: 'boards O-S03 and S-new (sessionnew) draw Full access\'s meaning word for word' },
  { text: 'Asks before every change. Remove it any time in Settings, Connectors.', why: 'board O-B05 draws this foot word for word' },
  { text: 'The gate failed. Fix what it found and ship the change again.', why: 'not copy: "Fix and retry" sends it to the agent as your next message' },
  { text: 'no data provider: call setProvider() before the modules mount', why: 'a programming error thrown before any screen exists; a person never reads it' },
  { text: 'boopis uses OpenAI\'s Sign in with ChatGPT program and never pools, resells or shares your sign-in.', why: 'legal: the terms of OpenAI\'s sign-in program, which the owner approved; shown behind the lab\'s info button' },
  { text: 'A server you rent. Bots there keep working when this computer is off.', why: 'story v7/bots-computer-setup 6a draws this lede word for word (owner, 12 Dec 2026)' },
  { text: 'The server did not answer. Check the address.', why: 'story v7/bots-computer-setup 6c draws this error word for word' },
  { text: 'The engine already runs there. Paste its access key.', why: 'story v7/bots-computer-setup 6e draws this lede word for word' },
  { text: 'The server answered with this key. If your host shows the same one, trust it.', why: 'story v7/bots-computer-setup 6b draws this lede word for word' },
  { text: 'The key works. To set up X, boopis needs the server\'s admin password once.', why: 'story v7/bots-computer-setup 6k draws this lede word for word (owner delegated, 13 Dec 2026)' },
  { text: 'X is ready. Its bots run there, each in its own computer.', why: 'story v7/bots-computer-setup 6h draws this lede word for word' },
  { text: 'On another network, boopis reaches it by its address, as it reaches a server. It has to be on.', why: 'story v7/bots-computer-setup 7f draws this lede word for word (owner, 11 Dec 2026)' },
  { text: 'A Mac mini, an old laptop: any computer of yours that stays on. boopis on it sets it up for you.', why: 'story v7/bots-computer-setup 8g draws this sub word for word (owner, 11 Dec 2026)' },
  { text: 'can wake it. This computer can.', why: 'story v7/bots-computer-setup 7b draws this sub word for word (design round, 11 Dec 2026)' },
  { text: 'So each bot gets its own container', why: 'story v7/bots-computer-setup 7b draws this sub word for word (design round, 11 Dec 2026)' },
  { text: 'boopis turns on SSH, and waking over the network if this computer can', why: 'story v7/bots-computer-setup 5a draws this sub word for word (owner, 11 Dec 2026)' },
  { text: 'The server refused the key. Put it on the server for X, then test again.', why: 'story v7/bots-computer-setup 6d draws this error word for word' },
  /* the owner's call (5 December 2026): the one exception to the copy rules that is a choice, not a board's word for word; the lede keeps its " so " */
  { text: 'You’re already set up, so this takes a few seconds. One thing is new.', why: 'the owner\'s call: board O-X03 draws this lede word for word, and the owner approved it over the copy rules' }
];
const allowed = new Set(ALLOW.map((a) => a.text));

/* the slots, by the kit's prop names and the keys the app fills */
const SHORT = new Set(['hint', 'sub', 'lede', 'desc', 'description', 'note', 'foot', 'tip', 'data-tip', 'effect', 'meaning', 'placeholder', 'detail', 'notice', 'why', 'empty', 'reason', 'caption', 'gaugesNote']);
const LONG = new Set(['text', 'title', 'label', 'aria-label', 'ariaLabel', 'message', 'ask', 'error', 'body', 'heading', 'who', 'receipt', 'word', 'closeLabel', 'inert', 'status']);
/* calls whose first argument a person reads */
const CALLS = { notify: 'notice', announce: 'notice', say: 'notice', Error: 'error', refused: 'notice', sayError: 'error' };
/* calls that are a bot speaking in its chat (thread content, not copy: RULES section 7), by file */
const CHAT_CALLS = { 'modules/onboarding/bots.ts': new Set(['notice']), 'modules/onboarding/exchange.ts': new Set(['notice']), 'modules/onboarding/team-step.ts': new Set(['notice']) };
/* constants named for a slot */
const CONST_SLOT = /(?:^|_)(HINT|TIP|DESC|NOTE|LINE|WORDS|FOOT|LEDE|SETUP|WHY|NATURE|BUILT_IN|TEXT|SUB|MESSAGE|NOTICE|EMPTY|SAID)(?:_|$)/;

/* the environment: desktops, window managers, display servers, keyring programs, the web view */
const ENV = /\b(?:GNOME|KDE|Plasma|KWallet|Hyprland|Sway|sway|i3wm|Xfce|Cinnamon|Budgie|X11|Xorg|Wayland|WebKitGTK|WebKit|Secret Service|gnome-keyring|libsecret|Mutter|KWin|llvmpipe|Mesa|Credential Manager|Keychain Access)\b/;

const blank = (m) => m.replace(/[^\n]/g, ' ');

/** the string literals of a TypeScript source, with where each starts, its text (an interpolation is `X`) and its slot */
export function literals(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === '\'' || c === '"') {
      let j = i + 1, t = '';
      while (j < n && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') { t += src[j + 1] ?? ''; j += 2; continue; } t += src[j]; j++; }
      out.push({ at: i, end: j + 1, text: t });
      i = j + 1; continue;
    }
    if (c === '`') {
      let j = i + 1, t = '';
      while (j < n && src[j] !== '`') {
        if (src[j] === '\\') { t += src[j + 1] ?? ''; j += 2; continue; }
        if (src[j] === '$' && src[j + 1] === '{') {
          let depth = 1; j += 2;
          while (j < n && depth) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; else if (src[j] === '`') { const e = src.indexOf('`', j + 1); j = e < 0 ? n : e; } j++; }
          t += 'X'; continue;
        }
        t += src[j]; j++;
      }
      out.push({ at: i, end: j + 1, text: t });
      i = j + 1; continue;
    }
    i++;
  }
  return out;
}

/** the ranges of `defineContract(…)` calls: a contract describes a component for the docs, and a person never reads it in the app */
function contractRanges(src) {
  const out = [];
  for (const m of src.matchAll(/defineContract\s*(?:<[^>(]*>)?\s*\(/g)) {
    let depth = 0, j = m.index + m[0].length - 1;
    for (; j < src.length; j++) { if (src[j] === '(') depth++; else if (src[j] === ')' && --depth === 0) break; }
    out.push([m.index, j]);
  }
  return out;
}

/** the slot a literal at `at` fills, from the code before it on its own expression: `key:`, a call, or a named constant */
function slotOf(code, at) {
  const before = code.slice(Math.max(0, at - 240), at);
  /* the expression the literal is part of: back to the last separator that is not inside a ternary or a concatenation */
  const m = /(?:[{,(]|^)\s*(?:'([\w-]+)'|"([\w-]+)"|([A-Za-z_$][\w$]*))\s*:\s*([^,;{}]*)$/.exec(before);
  if (m && !/=>/.test(m[4] ?? '')) return m[1] ?? m[2] ?? m[3];
  if (/\blog(?:ger)?\.(?:debug|info|warn|error)\s*\([^;]*$/.test(before)) return 'log';   /* the log: read in Diagnostics, never on a screen */
  const call = /(?:\b|\.)(notify|announce|say|Error|refused|sayError)\s*\(\s*([^,;{}()]*)$/.exec(before);
  if (call) return CALLS[call[1]];
  const k = /\bconst\s+([A-Z][A-Z0-9_]*)\s*(?::[^=]+)?=\s*([^,;{}]*)$/.exec(before);
  if (k && CONST_SLOT.test(k[1])) return 'const:' + k[1];
  return null;
}

const words = (t) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length;
const plain = (t) => t.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();

/** what is wrong with one string in one slot; [] when nothing */
export function judge(text, slot, { diagnostics = false } = {}) {
  const t = plain(text);
  if (!t || allowed.has(t) || allowed.has(text)) return [];
  if (!/[a-z]{2,}\s+[a-z]{2,}/i.test(t)) return [];          /* a word or two, an id, a code: nothing to judge */
  const short = SHORT.has(slot) || slot === 'notice' || slot === 'error' || slot.startsWith('const:');
  const bad = [];
  const ends = t.match(/[\p{L}\p{N})”’"X][.?!…](?=\s+[\p{Lu}X“"(])/gu) ?? [];
  if (ends.length) bad.push(['copy.sentences', 'more than one sentence']);
  if (short && words(t) > 12 && !slot.startsWith('const:') && slot !== 'error' && slot !== 'reason') bad.push(['copy.words', `${words(t)} words in a ${slot}`]);
  if (/\bso\b/i.test(t.replace(/\b(?:or so|so far|and so on|says? so|do(?:es)? so|said so|so that's)\b/gi, ''))) bad.push(['copy.so', '" so " joins clauses']);
  const colons = t.replace(/\w+:\/\//g, '').replace(/\d:\d/g, '').match(/:(?=\s)/g) ?? [];
  if (colons.length >= 2) bad.push(['copy.colons', 'chained colons']);
  else if (colons.length === 1) { const [head, tail] = t.split(/:\s/); if (words(head ?? '') <= 3 && words(tail ?? '') >= 5 && !/X/.test(tail ?? '')) bad.push(['copy.colons', 'a label, a colon, then a clause']); }
  if ((SHORT.has(slot) || slot === 'notice') && /\([^)]*[a-z]{3,}[^)]*\)/i.test(t)) bad.push(['copy.parens', 'parentheses carry a second thought']);
  if (!diagnostics && ENV.test(t)) bad.push(['copy.env', `names the environment (${ENV.exec(t)?.[0]})`]);
  return bad;
}

const HTML_ATTR = /\b(aria-label|data-tip|placeholder|title)="([^"]{4,})"/g;
const HTML_NOTE = /<p class="k7-(?:page|pane)__(?:note|none)[^"]*"[^>]*>([^<]{4,})</g;

function sourceFiles(dir) {
  const out = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) out.push(...sourceFiles(p)); else if (d.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

/** scan one source's text; `rel` is its path under src */
export function scanSource(src, rel) {
  const findings = [];
  const diagnostics = DIAGNOSTICS.some((r) => r.test(rel));
  const contracts = contractRanges(src);
  const lineOf = (at) => src.slice(0, at).split('\n').length;
  /* the code with every literal and comment blanked, so the slot is read from code only */
  const lits = literals(src);
  let code = src;
  for (const l of lits) code = code.slice(0, l.at + 1) + blank(code.slice(l.at + 1, l.end - 1)) + code.slice(l.end - 1);
  code = code.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, a) => a + ' '.repeat(m.length - a.length));
  for (const l of lits) {
    if (contracts.some(([a, b]) => l.at > a && l.at < b)) continue;
    const add = (slot, text) => { for (const [check, msg] of judge(text, slot, { diagnostics })) findings.push({ check, file: 'src/' + rel, line: lineOf(l.at), slot, msg, text: plain(text).slice(0, 200) }); };
    if (/<[a-z]/i.test(l.text)) {
      for (const m of l.text.matchAll(HTML_ATTR)) add(m[1], m[2]);
      for (const m of l.text.matchAll(HTML_NOTE)) add('note', m[1]);
      continue;
    }
    const slot = slotOf(code, l.at);
    if (slot === 'log' || (slot && CHAT_CALLS[rel]?.has(slot))) continue;
    if (slot && (SHORT.has(slot) || LONG.has(slot) || slot === 'notice' || slot === 'error' || slot.startsWith('const:'))) add(slot, l.text);
    /* any other literal that reads as prose (a returned sentence, a part of a concatenation): the sentence, "so", colon and
       environment rules, without a slot's word limit */
    else if (!/[{};=<>|\\]|=>|\$\{/.test(l.text) && /\p{Lu}?[\p{Ll}’']{2,} [\p{Ll}’']{2,} [\p{Ll}’']{2,}/u.test(l.text)) add('text', l.text);
  }
  return findings;
}

/* the data files whose words reach the UI: the error catalog's sentences and the providers catalogue's hints, notes and reasons */
const PROVIDER_KEYS = new Set(['hint', 'summary', 'text', 'reason', 'not_applicable', 'none_listed']);
function scanJson(path, rel) {
  const findings = [];
  const j = JSON.parse(readFileSync(path, 'utf8'));
  if (rel.endsWith('errors.json')) {
    for (const e of j.errors) if (e.user) for (const [check, msg] of judge(e.user, 'error')) findings.push({ check, file: rel, line: 0, slot: e.code, msg, text: e.user });
    return findings;
  }
  const walk = (o, key) => {
    if (Array.isArray(o)) { for (const v of o) walk(v, key); return; }
    if (o && typeof o === 'object') { for (const [k, v] of Object.entries(o)) if (!['engine_source', 'evidence', 'about', 'not_offered', 'decisions', 'spikes', 'never_frontier'].includes(k)) walk(v, k); return; }
    if (typeof o === 'string' && PROVIDER_KEYS.has(key)) for (const [check, msg] of judge(o, key === 'text' ? 'note' : 'hint')) findings.push({ check, file: rel, line: 0, slot: key, msg, text: o });
  };
  walk(j, '');
  return findings;
}

/** every finding of the app's copy */
export function scanCopy() {
  const findings = [];
  for (const f of sourceFiles(SRC)) {
    const rel = relative(SRC, f).replace(/\\/g, '/');
    if (SKIP.some((r) => r.test(rel)) || REPORT.some((r) => r.test(rel))) continue;
    findings.push(...scanSource(readFileSync(f, 'utf8'), rel));
  }
  for (const rel of ['crates/hx-proto/errors.json', 'apps/shared/data/providers.json']) {
    const p = join(REPO, rel);
    if (existsSync(p)) findings.push(...scanJson(p, rel));
  }
  return findings;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const found = scanCopy();
  for (const f of found) console.log(`${f.file}:${f.line}  ${f.check}  [${f.slot}] ${f.msg}\n    ${f.text}`);
  console.log(found.length ? `\n${found.length} copy finding(s): docs/kit/RULES.md section 7` : 'copy: no findings');
  process.exit(found.length ? 1 : 0);
}
