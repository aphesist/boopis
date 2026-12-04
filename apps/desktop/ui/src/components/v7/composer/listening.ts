/* Composer, listening (owner test 1, 16: "mainly an audio-wave, like the one chatgpt has (side fades, inside the composer) and an
   obfuscated text surging, that'd be your words getting transcribed, right over it"). While the mic is on, the composer's line is
   × (cancel: stop and drop what was dictated), the wave, ✓ (stop and keep the words in the text, to edit; it does not send), at the
   composer's own height, corners and width. Esc is ×, Enter is ✓.

   The wave: bars 2 px wide, 3 apart, rounded, in --text at 55%; at silence a bar is a dot. The newest bar enters at the right and the
   row scrolls left; both ends fade under strips of the box's ground (composer.css). It is drawn on a canvas in one rAF (no layout per frame) from the
   microphone's level, which the host reports about 30 times a second (`level`, 0 to 1000: the RMS of the last 20 ms frames).
   The words: what was transcribed so far (the dictation's real partials and finals, never made up) surfaces over the wave, centred, at
   the composer's text size. A new word comes in faint for 350 ms, then resolves (opacity only, L-scroll-6); older words slide out under the left strip.
   Reduced motion: words fade in from nothing, and the wave is a still row of the current level. */

/** a bar's height for a level (0 to 1000, the RMS in thousandths of full scale): a dot at silence, then by loudness in decibels from
    -60 dBFS (silence) to 0, so quiet speech still moves the wave */
export function barHeight(level: number, max: number, dot = 2): number {
  const rms = Math.max(0, Math.min(1, level / 1000));
  const db = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
  const v = Math.max(0, Math.min(1, (db + 60) / 60));
  return Math.round((dot + v * (max - dot)) * 10) / 10;
}

/** the words to show: the last `max` of what was heard, each marked new when it was not there before at its place */
export function wordsOf(prev: readonly string[], text: string, max = 12): { words: string[]; fresh: boolean[] } {
  const words = text.trim().split(/\s+/).filter(Boolean).slice(-max);
  /* the words that stay are the ones the last showing ended with; a partial that rewrote a word makes it new again */
  const keep = new Set<number>();
  const off = Math.max(0, prev.length - words.length);
  for (let i = 0; i < words.length; i++) { const j = i + (prev.length > words.length ? off : 0); if (prev[j] === words[i]) keep.add(i); else break; }
  /* the window moved (older words slid out): match from the end of what was shown */
  if (!keep.size && prev.length) {
    const last = prev[prev.length - 1], at = words.lastIndexOf(last ?? '');
    for (let i = 0; i <= at; i++) if (prev[prev.length - 1 - at + i] === words[i]) keep.add(i);
  }
  return { words, fresh: words.map((_, i) => !keep.has(i)) };
}

const REVEAL_MS = 350, PITCH = 5, BAR = 2;
export interface Listening {
  /** a level arrived (0 to 1000) */
  level(v: number): void;
  /** the words heard so far in this dictation (finals and the current partial) */
  words(text: string): void;
  start(): void;
  stop(): void;
}
/** wire a composer's listening row: its wave and its words */
export function wireListening(c: HTMLElement): Listening | null {
  const row = c.querySelector<HTMLElement>('.k7-composer__listen');
  const canvas = row?.querySelector<HTMLCanvasElement>('.k7-composer__wave');
  const heard = row?.querySelector<HTMLElement>('.k7-composer__heard');
  if (!row || !canvas || !heard) return null;
  const reduce = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let levels: number[] = [], raf = 0, last = 0, shift = 0, w = 0, h = 0, dpr = 1, colour = '', running = false, shown: string[] = [];
  const ctx = (): CanvasRenderingContext2D | null => { try { return canvas.getContext('2d'); } catch { return null; } };
  const size = (): void => {
    const r = canvas.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1; w = r.width; h = r.height;
    canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr));
    colour = getComputedStyle(canvas).color;
  };
  const draw = (t: number): void => {
    raf = 0;
    if (!running) return;   /* stopped: a frame already asked for draws nothing */
    const g = ctx(); if (!g || !w) return;
    const still = reduce();
    /* the row scrolls one pitch per level that arrives, eased over the frames between (a level every ~33 ms) */
    if (!still && last) shift = Math.max(0, shift - (t - last) / 33 * PITCH);
    last = t;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.fillStyle = colour;
    const n = Math.ceil(w / PITCH) + 1, mid = h / 2;
    for (let i = 0; i < n; i++) {
      const v = still ? levels[levels.length - 1] ?? 0 : levels[levels.length - 1 - i] ?? 0;
      const bh = barHeight(v, h - 4, BAR);
      const x = w - BAR - i * PITCH + (still ? 0 : shift);
      g.beginPath();
      g.roundRect?.(x, mid - bh / 2, BAR, bh, BAR / 2);
      if (!g.roundRect) g.rect(x, mid - bh / 2, BAR, bh);
      g.fill();
    }
    if (running && !still) raf = requestAnimationFrame(draw);
  };
  const kick = (): void => { if (!raf && running) raf = requestAnimationFrame(draw); };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { size(); kick(); }) : null;
  return {
    level(v) {
      levels.push(v); if (levels.length > 400) levels = levels.slice(-200);
      shift = Math.min(shift + PITCH, PITCH * 3);
      kick();
    },
    words(text) {
      const { words, fresh } = wordsOf(shown, text);
      shown = words;
      const spans = [...heard.children] as HTMLElement[];
      /* a word that stays keeps its element; a new one is a new element, whose entrance (blurred and faint, then clear: CSS) plays once */
      words.forEach((wd, i) => {
        const had = spans[i];
        if (had && !fresh[i]) { if (had.textContent !== wd) had.textContent = wd; return; }
        const s = document.createElement('span');
        s.className = 'k7-composer__word'; s.setAttribute('data-new', ''); s.textContent = wd;
        window.setTimeout(() => { s.removeAttribute('data-new'); }, REVEAL_MS);
        if (had) had.replaceWith(s); else heard.append(s);
      });
      for (const x of [...heard.children].slice(words.length)) x.remove();
      /* centred while the words fit, the newest kept in sight once they do not (one read per update, never per frame) */
      heard.toggleAttribute('data-overflow', heard.scrollWidth > heard.clientWidth + 1);
    },
    start() { running = true; levels = []; shown = []; heard.replaceChildren(); size(); ro?.observe(canvas); kick(); },
    stop() { running = false; raf = 0; ro?.disconnect(); heard.replaceChildren(); shown = []; }
  };
}
