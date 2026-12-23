const ID = /[\p{L}\p{N}_$]/u;

export function rust(s) {
  const out = [], n = s.length;
  let i = 0;
  if (s.startsWith('#!') && !/^#!\s*\[/.test(s)) { const e = eol(s, 0); out.push({ start: 0, end: e, kind: 'shebang' }); i = e; }
  while (i < n) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '/') {
      const e = eol(s, i), t = s.slice(i, i + 4);
      out.push({ start: i, end: e, kind: (t.startsWith('///') && t !== '////') || t.startsWith('//!') ? 'doc' : 'line' });
      i = e; continue;
    }
    if (c === '/' && s[i + 1] === '*') {
      const from = i;
      let depth = 1; i += 2;
      while (i < n && depth) {
        if (s[i] === '/' && s[i + 1] === '*') { depth++; i += 2; } else if (s[i] === '*' && s[i + 1] === '/') { depth--; i += 2; } else i++;
      }
      const t = s.slice(from, from + 5);
      out.push({ start: from, end: i, kind: t.startsWith('/*!') || (t.startsWith('/**') && t[3] !== '*' && t[3] !== '/') ? 'doc' : 'block' });
      continue;
    }
    if (/[A-Za-z_0-9\u0080-\uffff]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z_0-9\u0080-\uffff]/.test(s[j])) j++;
      const w = s.slice(i, j);
      if (/^(r|br|cr)$/.test(w) && (s[j] === '"' || s[j] === '#')) {
        let h = 0;
        while (s[j + h] === '#') h++;
        if (s[j + h] === '"') { const close = '"' + '#'.repeat(h), k = s.indexOf(close, j + h + 1); i = k < 0 ? n : k + close.length; continue; }
        i = j + h; continue;
      }
      i = j; continue;
    }
    if (c === '"') { i++; while (i < n && s[i] !== '"') i += s[i] === '\\' ? 2 : 1; i++; continue; }
    if (c === "'") {
      if (s[i + 1] === '\\') { i += 3; while (i < n && s[i] !== "'") i++; i++; continue; }
      const cp = s.codePointAt(i + 1), w = cp > 0xffff ? 2 : 1;
      i += s[i + 1 + w] === "'" ? w + 2 : 1;
      continue;
    }
    i++;
  }
  return out;
}
const eol = (s, i) => { const e = s.indexOf('\n', i); return e < 0 ? s.length : e; };

export const js = (parseSync, name) => (s) => {
  const lang = /\.d\.[mc]?ts$/.test(name) ? 'dts' : /\.[jt]sx$/.test(name) ? 'tsx' : /\.(ts|mts|cts)$/.test(name) ? 'ts' : 'jsx';
  const r = parseSync(name, s, { lang });
  if (r.errors.length) throw new Error(name + ': ' + r.errors[0].message);
  const out = r.comments.map((c) => ({ start: c.start, end: c.end, kind: c.type === 'Line' ? 'line' : /^\*(?!\*)/.test(c.value) && c.value.length > 1 ? 'doc' : 'block' }));
  if (!s.startsWith('#!')) return out;
  return [{ start: 0, end: eol(s, 0), kind: 'shebang' }, ...out.filter((c) => c.start > 0)];
};

export function css(s) {
  const out = [];
  for (let i = 0; i < s.length;) {
    if (s[i] === '/' && s[i + 1] === '*') { const k = s.indexOf('*/', i + 2), e = k < 0 ? s.length : k + 2; out.push({ start: i, end: e, kind: 'block' }); i = e; continue; }
    if (s[i] === '"' || s[i] === "'") { const q = s[i++]; while (i < s.length && s[i] !== q && s[i] !== '\n') i += s[i] === '\\' ? 2 : 1; i++; continue; }
    const u = /^url\(\s*(?!["'\s])/i.exec(s.slice(i, i + 12));
    if (u && !/[\w-]/.test(s[i - 1] ?? '')) { const k = s.indexOf(')', i); i = k < 0 ? s.length : k + 1; continue; }
    i++;
  }
  return out;
}

export function toml(s) {
  const out = [];
  for (let i = 0; i < s.length;) {
    const c = s[i], t = s.slice(i, i + 3);
    if (t === '"""' || t === "'''") { let k = i + 3; while (k < s.length && s.slice(k, k + 3) !== t) k += t === '"""' && s[k] === '\\' ? 2 : 1; k += 3; while (s[k] === c) k++; i = k; continue; }
    if (c === '"' || c === "'") { i++; while (i < s.length && s[i] !== c && s[i] !== '\n') i += c === '"' && s[i] === '\\' ? 2 : 1; i++; continue; }
    if (c === '#') { const e = eol(s, i); out.push({ start: i, end: e, kind: 'line' }); i = e; continue; }
    i++;
  }
  return out;
}

export function shell(s) {
  const out = [], n = s.length, heres = [];
  let i = 0;
  if (s.startsWith('#!')) { i = eol(s, 0); out.push({ start: 0, end: i, kind: 'shebang' }); }
  const dq = () => { i++; while (i < n && s[i] !== '"') { if (s[i] === '\\') i += 2; else if (s[i] === '$' && s[i + 1] === '(' && s[i + 2] !== '(') { i += 2; code(')'); } else if (s[i] === '$' && s[i + 1] === '{') brace(); else if (s[i] === '`') tick(); else i++; } i++; };
  const sq = () => { const k = s.indexOf("'", i + 1); i = k < 0 ? n : k + 1; };
  const tick = () => { i++; while (i < n && s[i] !== '`') i += s[i] === '\\' ? 2 : 1; i++; };
  const brace = () => { i += 2; let d = 1; while (i < n && d) { const c = s[i]; if (c === '\\') i += 2; else if (c === "'") sq(); else if (c === '"') dq(); else if (c === '$' && s[i + 1] === '(' && s[i + 2] !== '(') { i += 2; code(')'); } else if (c === '$' && s[i + 1] === '{') brace(); else { if (c === '{') d++; if (c === '}') d--; i++; } } };
  function code(until) {
    let paren = 0, word = true, cases = 0;
    while (i < n) {
      const c = s[i];
      if (c === '\n') {
        i++;
        while (heres.length) { const h = heres.shift(); while (i < n) { const e = eol(s, i), l = s.slice(i, e); i = Math.min(n, e + 1); if ((h.dash ? l.replace(/^\t+/, '') : l) === h.tag) break; } }
        word = true; continue;
      }
      if (c === '#' && word) { const e = eol(s, i); out.push({ start: i, end: e, kind: 'line' }); i = e; continue; }
      if (word) {
        const w = /^(case|esac)\b/.exec(s.slice(i, i + 5));
        if (w) { cases += w[1] === 'case' ? 1 : -1; i += 4; word = false; continue; }
      }
      if (c === '\\') { i += 2; word = false; continue; }
      if (c === "'") { sq(); word = false; continue; }
      if (c === '"') { dq(); word = false; continue; }
      if (c === '`') { tick(); word = false; continue; }
      if (c === '$') {
        if (s[i + 1] === "'") { i += 2; while (i < n && s[i] !== "'") i += s[i] === '\\' ? 2 : 1; i++; word = false; continue; }
        if (s[i + 1] === '{') { brace(); word = false; continue; }
        if (s.startsWith('$((', i)) { i += 3; let d = 2; while (i < n && d) { if (s[i] === '(') d++; if (s[i] === ')') d--; i++; } word = false; continue; }
        if (s[i + 1] === '(') { i += 2; code(')'); word = false; continue; }
        i += 2; word = false; continue;
      }
      if (c === '<' && s[i + 1] === '<' && s[i + 2] !== '<') {
        const m = /^<<(-?)\s*(?:'([^']+)'|"([^"]+)"|\\?([\w.-]+))/.exec(s.slice(i, i + 80));
        if (m) { heres.push({ dash: !!m[1], tag: m[2] ?? m[3] ?? m[4] }); i += m[0].length; word = false; continue; }
      }
      if (c === '<' && s.startsWith('<<<', i)) { i += 3; word = true; continue; }
      if (c === '(') { paren++; i++; word = true; continue; }
      if (c === ')') { if (paren) paren--; else if (until === ')' && cases <= 0) { i++; return; } i++; word = true; continue; }
      word = /[\s;&|]/.test(c); i++;
    }
  }
  code(null);
  return out;
}

export function yaml(s) {
  const out = [];
  const lines = s.split('\n');
  let at = 0, scalar = null;
  for (const [n, l] of lines.entries()) {
    const ind = l.search(/\S/), start = at;
    at += l.length + 1;
    if (scalar) {
      if (ind < 0 || ind > scalar.indent) { scalar.end = at - 1; continue; }
      flush(); scalar = null;
    }
    if (ind < 0) continue;
    let i = 0, q = null, prev = ' ', hash = -1;
    for (; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === '\\' && q === '"') i++; else if (c === q) q = null; continue; }
      if ((c === '"' || c === "'") && /[\s[{,:-]/.test(prev)) { q = c; prev = c; continue; }
      if (c === '#' && /\s/.test(prev)) { hash = i; break; }
      prev = c;
    }
    if (hash >= 0) out.push({ start: start + hash, end: start + l.length, kind: 'line' });
    const body = (hash >= 0 ? l.slice(0, hash) : l).trimEnd();
    if (/(?:^|[\s:-])[|>][+-]?\d?[+-]?$/.test(body)) {
      const dash = /^(\s*(?:-\s+)*)/.exec(l)[1].length;
      scalar = { indent: /^\s*-\s/.test(l) && /^\s*(?:-\s+)+[\w-]+:/.test(l) ? dash : ind, start: at, end: at, run: /\brun:\s*\|/.test(body), line: n };
    }
  }
  if (scalar) flush();
  return out;
  function flush() {
    if (!scalar.run) return;
    const { start, end } = scalar, own = shellOf(lines, scalar.line, scalar.indent);
    const find = own === null || /\b(bash|sh)\b/.test(own) ? shell : /pwsh|powershell/.test(own) ? powershell : hashLines;
    for (const c of find(s.slice(start, end))) out.push({ start: c.start + start, end: c.end + start, kind: 'embedded' });
  }
}
function shellOf(lines, at, indent) {
  const column = (l) => l.replace(/^\s*(?:-\s+)*/, (m) => ' '.repeat(m.length)).search(/\S/);
  const inStep = (i) => lines[i] !== undefined && (!/\S/.test(lines[i]) || column(lines[i]) >= indent);
  const shellAt = (i) => (column(lines[i]) === indent ? /^\s*(?:-\s+)*shell:\s*(\S+)/.exec(lines[i])?.[1] : undefined);
  const starts = (i) => /^\s*-\s/.test(lines[i]) && column(lines[i]) === indent;
  for (let i = at; inStep(i); i--) { const x = shellAt(i); if (x) return x; if (starts(i)) break; }
  for (let i = at + 1; inStep(i) && !starts(i); i++) { const x = shellAt(i); if (x) return x; }
  return null;
}

export function powershell(s) {
  const out = [];
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '<' && s[i + 1] === '#') { const k = s.indexOf('#>', i), e = k < 0 ? s.length : k + 2; out.push({ start: i, end: e, kind: /^\s*\.[A-Z]/m.test(s.slice(i + 2, e)) ? 'doc' : 'block' }); i = e; continue; }
    if (c === '@' && (s[i + 1] === '"' || s[i + 1] === "'") && /^\s*\n/.test(s.slice(i + 2, i + 40))) { const k = s.indexOf('\n' + s[i + 1] + '@', i); i = k < 0 ? s.length : k + 3; continue; }
    if (c === '`') { i += 2; continue; }
    if (c === "'") { const k = s.indexOf("'", i + 1); i = k < 0 ? s.length : k + 1; continue; }
    if (c === '"') { i++; while (i < s.length && s[i] !== '"') i += s[i] === '`' ? 2 : 1; i++; continue; }
    if (c === '#' && /[\s;(){}|,=]/.test(s[i - 1] ?? '\n')) { const e = eol(s, i); out.push({ start: i, end: e, kind: 'line' }); i = e; continue; }
    i++;
  }
  return out;
}

export const html = (inner) => (s) => {
  const out = [], re = /<!--[\s\S]*?-->|<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  for (const m of s.matchAll(re)) {
    if (m[0].startsWith('<!--')) { out.push({ start: m.index, end: m.index + m[0].length, kind: 'block' }); continue; }
    if (/type=["'](?!module|text\/javascript)/i.test(m[2])) continue;
    const at = m.index + m[0].indexOf('>') + 1;
    for (const c of (m[1].toLowerCase() === 'style' ? css : inner)(m[3])) out.push({ ...c, start: c.start + at, end: c.end + at });
  }
  return out;
};
export function scheme(s) {
  const out = [];
  for (let i = 0; i < s.length;) {
    if (s[i] === '"') { i++; while (i < s.length && s[i] !== '"') i += s[i] === '\\' ? 2 : 1; i++; continue; }
    if (s[i] === ';') { const e = eol(s, i); out.push({ start: i, end: e, kind: 'line' }); i = e; continue; }
    i++;
  }
  return out;
}
export const hashLines = (s) => [...s.matchAll(/^[ \t]*(#.*)$/gm)].map((m) => ({ start: m.index + m[0].length - m[1].length, end: m.index + m[0].length, kind: 'line' }));
