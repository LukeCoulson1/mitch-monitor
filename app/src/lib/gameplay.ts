// Telling gameplay apart from menus, lobbies, loading screens and alt-tab time, so a session's
// average FPS and 1% / 0.1% lows describe playing the game, not sitting in a lobby.
// Pure functions so they can be unit-tested.

/** One tick's frames from the service: count, total ms, and a sparse log histogram [bin, count, ...]. */
export interface FrameHist { n: number; s: number; b: number[] }

/** p = playing, m = menu or lobby, l = loading (no or very few frames), a = away (alt-tabbed). */
export type Phase = 'p' | 'm' | 'l' | 'a';

export interface TickSignal {
  t: number;
  fps: number | null;
  /** game window in front (null = unknown) */
  fg: boolean | null;
  /** system mouse cursor visible (null = unknown) */
  cursor: boolean | null;
}

// must match GameCapture.FhBase / FhStep in the service
export const FH_BASE = 0.5;
export const FH_STEP = 1.01;
export const binMs = (b: number) => FH_BASE * Math.pow(FH_STEP, b);

const LOADING_FPS = 10;
/** cursor-visible stretches shorter than this inside gameplay are a scoreboard, map or inventory: still playing */
const MENU_BLIP_MS = 10_000;
/** cursor-hidden stretches shorter than this between menus aren't gameplay */
const PLAY_BLIP_MS = 10_000;
/** frame drops shorter than this inside gameplay are stutters, which belong in the lows */
const LOAD_BLIP_MS = 5_000;
/** the cursor only tells menus from play in games that hide it while playing */
const MIN_HIDDEN_MS = 60_000;

function durations(ticks: TickSignal[]): number[] {
  const d = ticks.map((x, i) => (i + 1 < ticks.length ? ticks[i + 1].t - x.t : NaN));
  const known = d.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  const typical = known.length ? known[known.length >> 1] : 1000;
  return d.map((x) => (Number.isFinite(x) && x > 0 && x < typical * 5 ? x : typical));
}

interface Run { phase: Phase; from: number; to: number; ms: number }

function runsOf(ph: Phase[], dur: number[]): Run[] {
  const out: Run[] = [];
  ph.forEach((p, i) => {
    const last = out[out.length - 1];
    if (last && last.phase === p) { last.to = i + 1; last.ms += dur[i]; }
    else out.push({ phase: p, from: i, to: i + 1, ms: dur[i] });
  });
  return out;
}

/** Relabel short runs from their neighbours, one rule at a time. */
function smooth(ph: Phase[], dur: number[], what: Phase, maxMs: number, decide: (prev?: Phase, next?: Phase) => Phase | null) {
  const runs = runsOf(ph, dur);
  runs.forEach((r, i) => {
    if (r.phase !== what || r.ms >= maxMs) return;
    const to = decide(runs[i - 1]?.phase, runs[i + 1]?.phase);
    if (to) for (let k = r.from; k < r.to; k++) ph[k] = to;
  });
}

export function classify(ticks: TickSignal[]): Phase[] {
  const dur = durations(ticks);
  const loading = (x: TickSignal) => x.fps == null || !Number.isFinite(x.fps) || x.fps < LOADING_FPS;

  let hidden = 0, shown = 0;
  ticks.forEach((x, i) => {
    if (x.fg === false || loading(x)) return;
    if (x.cursor === false) hidden += dur[i];
    else if (x.cursor === true) shown += dur[i];
  });
  const cursorTells = hidden >= MIN_HIDDEN_MS && hidden >= 0.1 * (hidden + shown);

  const ph: Phase[] = ticks.map((x) =>
    x.fg === false ? 'a' : loading(x) ? 'l' : cursorTells && x.cursor === true ? 'm' : 'p');

  smooth(ph, dur, 'l', LOAD_BLIP_MS, (a, b) => (a === 'p' && b === 'p' ? 'p' : null));
  smooth(ph, dur, 'm', MENU_BLIP_MS, (a, b) => (a === 'p' && b === 'p' ? 'p' : null));
  smooth(ph, dur, 'p', PLAY_BLIP_MS, (a, b) => (a === 'p' || b === 'p' ? null : a === 'm' || b === 'm' ? 'm' : null));
  return ph;
}

/** Add histograms together. */
export function mergeHist(hs: (FrameHist | null | undefined)[]): FrameHist {
  const bins = new Map<number, number>();
  let n = 0, s = 0;
  for (const h of hs) {
    if (!h) continue;
    n += h.n;
    s += h.s;
    for (let i = 0; i + 1 < h.b.length; i += 2) bins.set(h.b[i], (bins.get(h.b[i]) ?? 0) + h.b[i + 1]);
  }
  const b: number[] = [];
  for (const k of [...bins.keys()].sort((x, y) => x - y)) b.push(k, bins.get(k)!);
  return { n, s: Math.round(s * 100) / 100, b };
}

export interface FpsStats { avg: number | null; low1: number | null; low01: number | null; stutters: number | null; frames: number }

/** Average FPS, the average FPS of the slowest 1% and 0.1% of frames, and frames over 50 ms. */
export function fpsStats(h: FrameHist): FpsStats {
  if (!h.n || !h.s) return { avg: null, low1: null, low01: null, stutters: null, frames: 0 };
  const pairs: [number, number][] = [];
  for (let i = 0; i + 1 < h.b.length; i += 2) pairs.push([h.b[i], h.b[i + 1]]);
  pairs.sort((x, y) => y[0] - x[0]);
  const total = pairs.reduce((a, p) => a + p[1], 0);
  const low = (fraction: number) => {
    if (total < 100) return null;
    const want = Math.max(1, Math.ceil(total * fraction));
    let taken = 0, sum = 0;
    for (const [b, c] of pairs) {
      const take = Math.min(c, want - taken);
      sum += take * binMs(b);
      taken += take;
      if (taken >= want) break;
    }
    return 1000 / (sum / taken);
  };
  return {
    avg: (1000 * h.n) / h.s,
    low1: low(0.01),
    low01: low(0.001),
    stutters: pairs.reduce((a, [b, c]) => a + (binMs(b) > 50 ? c : 0), 0),
    frames: h.n,
  };
}

/** Index ranges [from, to) that cut n ticks into at most max blocks, lined up with the recap's downsampling. */
export function blockRanges(n: number, max: number): [number, number][] {
  if (n <= max) return Array.from({ length: n }, (_, i) => [i, i + 1]);
  const step = n / max;
  return Array.from({ length: max }, (_, i) => [Math.floor(i * step), Math.floor((i + 1) * step)]);
}

/** The phase covering most of a block's time. */
export function majority(ph: Phase[], dur: number[], from: number, to: number): Phase {
  const w: Record<Phase, number> = { p: 0, m: 0, l: 0, a: 0 };
  for (let i = from; i < to; i++) w[ph[i]] += dur[i] ?? 0;
  return (Object.keys(w) as Phase[]).reduce((a, b) => (w[b] > w[a] ? b : a), 'p');
}

export { durations as tickDurations };

/** Contiguous stretches of blocks with the same phase and the same counted/left-out choice. */
export function segments(phase: string, include: string, ms: number[]): { from: number; to: number; phase: Phase; on: boolean; ms: number }[] {
  const out: { from: number; to: number; phase: Phase; on: boolean; ms: number }[] = [];
  for (let i = 0; i < phase.length; i++) {
    const p = phase[i] as Phase, on = include[i] === '1';
    const last = out[out.length - 1];
    if (last && last.phase === p && last.on === on) { last.to = i + 1; last.ms += ms[i] ?? 0; }
    else out.push({ from: i, to: i + 1, phase: p, on, ms: ms[i] ?? 0 });
  }
  return out;
}

export const PHASE_LABEL: Record<Phase, string> = { p: 'Gameplay', m: 'Menus & lobbies', l: 'Loading', a: 'Alt-tabbed' };
