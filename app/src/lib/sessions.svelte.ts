// Records a game session while PresentMon is capturing, then saves a recap.

import { monitor } from './store.svelte.ts';
import { invokeSafe, inTauri } from './source.ts';
import { limitsFor } from './curate.ts';
import { notify } from './alerts.ts';
import type { KeySensors } from './curate.ts';
import { bundle, exportFileName, parseSessionFile } from './sessionfile.ts';
import { blockRanges, countedByDefault, classify, fpsStats, majority, mergeHist, tickDurations, type FrameHist, type FpsStats, type Phase, type TickSignal } from './gameplay.ts';

export const SERIES = ['fps', 'frametime', 'latency', 'cpuTemp', 'gpuHot', 'gpuTemp', 'gpuMem', 'cpuPower', 'gpuPower', 'cpuClock', 'gpuClock', 'cpuLoad', 'gpuLoad', 'cpuVcore', 'ping'] as const;
export type SeriesKey = (typeof SERIES)[number];

export interface Agg { min: number; max: number; avg: number }

export interface SessionSummary {
  id: string;
  game: string;
  start: number;
  end: number;
  avgFps: number | null;
  low1: number | null;
  low01: number | null;
  stutters: number | null;
  cpuTempMax: number | null;
  gpuTempMax: number | null;
  verdict: string;
  cpuName: string;
  gpuName: string;
  /** time counted as gameplay (menus, loading and alt-tab left out); missing on older sessions */
  playMs?: number;
}

/**
 * Per-block frame data, so the recap can recount FPS when a stretch is marked as gameplay or not.
 * Blocks line up with the downsampled series (one block per chart point).
 */
export interface GameplayData {
  /** frames, total frame ms and log histogram per block */
  n: number[];
  s: number[];
  b: number[][];
  /** block length in ms */
  ms: number[];
  /** detected phase per block (p/m/l/a/q) */
  phase: string;
  /** counted in the stats per block (1/0); starts as gameplay or probable lobby (p/q) */
  include: string;
}

export interface SessionData {
  summary: SessionSummary;
  t: number[];
  series: Partial<Record<SeriesKey, (number | null)[]>>;
  stats: Partial<Record<SeriesKey, Agg>>;
  health: { nearLimitSec: number; nearLimitWhat: string; wheaDelta: number | null; gpuBoundPct: number | null; pingAvg: number | null };
  voltages: { label: string; min: number; max: number }[];
  gameplay?: GameplayData;
}

const MAX_POINTS = 1200;
const MIN_SESSION_MS = 60_000;

class Recorder {
  current = $state<{ pid: number; game: string; start: number } | null>(null);
  lastSaved = $state<SessionSummary | null>(null);
  /** what the game is doing right now, as far as the session stats are concerned */
  phase = $state<Phase | null>(null);
  /** gameplay time counted so far */
  playMs = $state(0);
  private save = true;
  private t: number[] = [];
  private sig: TickSignal[] = [];
  private fh: (FrameHist | null)[] = [];
  private liveFrom = 0;
  private series: Record<string, (number | null)[]> = {};
  private volt: Record<string, { min: number; max: number }> = {};
  private nearLimit = 0;
  private nearWhat: Record<string, number> = {};
  private wheaStart: number | null = null;

  /** `save: false` tracks gameplay for live numbers only (the widget window). */
  start(opts: { save?: boolean } = {}) {
    this.save = opts.save ?? true;
    monitor.onTick(() => this.onTick());
  }

  /** "Reset min/max": live session FPS and lows start over (the saved recap still covers everything). */
  resetLive() {
    this.liveFrom = this.t.length;
    this.updateLive();
  }

  private onTick() {
    const g = monitor.game;
    const live = g && g.capturing && g.pid > 0;
    if (this.current && (!live || g!.pid !== this.current.pid)) void this.finish();
    if (live && !this.current) this.begin(g!.pid, g!.name, g!.since || Date.now());
    if (this.current) {
      this.sample();
      if (this.t.length % 3 === 1) this.updateLive();
    }
  }

  private begin(pid: number, game: string, since: number) {
    this.current = { pid, game, start: Math.min(since, Date.now()) };
    this.t = [];
    this.sig = [];
    this.fh = [];
    this.liveFrom = 0;
    this.series = {};
    this.volt = {};
    this.nearLimit = 0;
    this.nearWhat = {};
    this.wheaStart = monitor.value(monitor.layout?.key.whea);
  }

  /** Gameplay-only session average and lows replace the service's whole-capture numbers on screen. */
  private updateLive() {
    const key = monitor.layout?.key;
    if (!key || !this.current) return;
    const ph = classify(this.sig);
    const dur = tickDurations(this.sig);
    this.phase = ph[ph.length - 1] ?? null;
    let ms = 0;
    const hs: FrameHist[] = [];
    for (let i = this.liveFrom; i < ph.length; i++) {
      if (!countedByDefault(ph[i])) continue;
      ms += dur[i];
      if (this.fh[i]) hs.push(this.fh[i]!);
    }
    this.playMs = ms;
    if (!this.fh.some(Boolean)) return; // service without frame data: keep its numbers
    const f = fpsStats(mergeHist(hs));
    const o: Record<string, number | null> = {};
    if (key.avgFps) o[key.avgFps] = f.avg;
    if (key.low1) o[key.low1] = f.low1;
    if (key.low01) o[key.low01] = f.low01;
    if (key.stutters) o[key.stutters] = f.stutters;
    monitor.overrides = o;
  }

  private sample() {
    const key = monitor.layout?.key;
    if (!key) return;
    const now = Date.now();
    this.t.push(now);
    const fo = monitor.focus;
    const fresh = fo && fo.pid === this.current!.pid && now - fo.at < 3000;
    this.sig.push({ t: now, fps: monitor.value(key.fps), fg: fresh ? fo!.fg : null, cursor: fresh ? fo!.cursor : null });
    this.fh.push(monitor.frames);
    for (const k of SERIES) {
      const id = key[k as keyof KeySensors];
      (this.series[k] ??= []).push(monitor.value(id));
    }
    // every voltage on the Overview: session min/max for the recap
    for (const p of Object.values(monitor.layout!.panels)) {
      for (const grp of p.groups) for (const r of grp.rows) {
        if (r.sensor.type !== 'Voltage') continue;
        const v = monitor.value(r.id);
        if (v == null || v <= 0) continue;
        const label = `${p.title} · ${r.label}`;
        const a = this.volt[label];
        if (!a) this.volt[label] = { min: v, max: v };
        else { a.min = Math.min(a.min, v); a.max = Math.max(a.max, v); }
      }
    }
    // time within 10 °C of a critical limit
    let near = false;
    for (const id of [key.cpuTemp, key.gpuHot, key.gpuTemp, key.gpuMem]) {
      const info = monitor.info(id);
      const v = monitor.value(id);
      if (!info || v == null) continue;
      const lim = limitsFor(info.hw, info.s);
      if (lim && v >= lim.crit - 10) {
        near = true;
        const label = monitor.layout!.labels[id!] ?? info.s.name;
        this.nearWhat[label] = (this.nearWhat[label] ?? 0) + 1;
      }
    }
    if (near) this.nearLimit++;
  }

  private async finish() {
    const cur = this.current;
    this.current = null;
    this.phase = null;
    this.playMs = 0;
    monitor.overrides = {};
    if (!cur || !this.save) return;
    const end = Date.now();
    if (end - cur.start < MIN_SESSION_MS || this.t.length < 30) return;

    const key = monitor.layout?.key ?? {};
    const lastOf = (id?: string) => {
      const s = monitor.series(id);
      for (let i = s.length - 1; i >= 0; i--) if (Number.isFinite(s[i])) return s[i];
      return null;
    };

    // gameplay blocks, one per chart point
    const ph = classify(this.sig);
    const dur = tickDurations(this.sig);
    const ranges = blockRanges(this.t.length, MAX_POINTS);
    const gp: GameplayData = { n: [], s: [], b: [], ms: [], phase: '', include: '' };
    for (const [from, to] of ranges) {
      const h = mergeHist(this.fh.slice(from, to));
      gp.n.push(h.n);
      gp.s.push(h.s);
      gp.b.push(h.b);
      gp.ms.push(dur.slice(from, to).reduce((x, y) => x + y, 0));
      const p = majority(ph, dur, from, to);
      gp.phase += p;
      gp.include += countedByDefault(p) ? '1' : '0';
    }
    if (!gp.include.includes('1')) gp.include = '1'.repeat(gp.phase.length);
    const hasFrames = gp.n.some((x) => x > 0);

    // per-tick include flags from the blocks, so the full-resolution stats match what the recap recounts
    const inc: boolean[] = [];
    ranges.forEach(([from, to], i) => { for (let k = from; k < to; k++) inc[k] = gp.include[i] === '1'; });

    const wheaNow = monitor.value(key.whea);
    const wheaDelta = wheaNow != null && this.wheaStart != null ? wheaNow - this.wheaStart : null;
    const nearTop = Object.entries(this.nearWhat).sort((a, b) => b[1] - a[1])[0];
    const id = `${new Date(cur.start).toISOString().replace(/[:.]/g, '-')}`;

    const data: SessionData = {
      summary: {
        id,
        game: prettyGame(cur.game),
        start: cur.start,
        end,
        avgFps: null, low1: null, low01: null, stutters: null,
        cpuTempMax: null, gpuTempMax: null,
        verdict: '',
        cpuName: key.cpuName ?? 'CPU',
        gpuName: key.gpuName ?? 'GPU',
      },
      t: downsample(this.t),
      series: Object.fromEntries(Object.entries(this.series).map(([k, v]) => [k, downsample(v)])),
      stats: {},
      health: { nearLimitSec: this.nearLimit, nearLimitWhat: nearTop?.[0] ?? '', wheaDelta, gpuBoundPct: null, pingAvg: null },
      voltages: Object.entries(this.volt).map(([label, a]) => ({ label, ...a })),
      gameplay: hasFrames ? gp : undefined,
    };
    applyStats(data, this.series, inc);
    if (!hasFrames) {
      // older service without per-tick frames: its whole-capture numbers
      const s = data.summary;
      s.avgFps = lastOf(key.avgFps) ?? data.stats.fps?.avg ?? null;
      s.low1 = lastOf(key.low1);
      s.low01 = lastOf(key.low01);
      s.stutters = lastOf(key.stutters);
      s.verdict = verdictFor(data);
    }

    await saveSession(data);
    const summary = data.summary;
    this.lastSaved = summary;
    notify('Recap ready', `${summary.game}: ${summary.avgFps ? Math.round(summary.avgFps) + ' fps average' : 'session saved'}${summary.low1 ? `, 1% low ${Math.round(summary.low1)}` : ''}.`);
  }
}

/**
 * Fill a session's stats, FPS numbers and verdict from the stretches marked as gameplay.
 * `series`/`include` are per tick when a session is saved, per block when the recap recounts.
 */
function applyStats(d: SessionData, series: Partial<Record<string, (number | null)[]>>, include: boolean[]) {
  const counted = (xs: (number | null)[] | undefined) =>
    (xs ?? []).filter((x, i): x is number => include[i] !== false && x != null && Number.isFinite(x));
  const stats: SessionData['stats'] = {};
  for (const k of SERIES) {
    const xs = counted(series[k]);
    if (xs.length) stats[k] = { min: Math.min(...xs), max: Math.max(...xs), avg: xs.reduce((a, b) => a + b, 0) / xs.length };
  }
  d.stats = stats;
  const gl = counted(series.gpuLoad);
  d.health.gpuBoundPct = gl.length ? (100 * gl.filter((x) => x >= 95).length) / gl.length : null;
  d.health.pingAvg = stats.ping?.avg ?? null;
  const s = d.summary;
  s.cpuTempMax = stats.cpuTemp?.max ?? null;
  s.gpuTempMax = (stats.gpuHot ?? stats.gpuTemp)?.max ?? null;
  const g = d.gameplay;
  if (g) {
    const on = (i: number) => g.include[i] === '1';
    const f: FpsStats = fpsStats(mergeHist(g.n.map((n, i) => (on(i) ? { n, s: g.s[i], b: g.b[i] } : null))));
    s.avgFps = f.avg;
    s.low1 = f.low1;
    s.low01 = f.low01;
    s.stutters = f.stutters;
    s.playMs = g.ms.reduce((a, m, i) => a + (on(i) ? m : 0), 0);
  }
  s.verdict = verdictFor(d);
}

function verdictFor(d: SessionData): string {
  const { gpuBoundPct, wheaDelta, nearLimitSec } = d.health;
  const s = d.summary;
  let verdict = 'Session recorded.';
  if (gpuBoundPct != null && s.avgFps != null) {
    if (gpuBoundPct >= 75) verdict = `GPU-bound ${Math.round(gpuBoundPct)}% of the time, CPU had headroom.`;
    else if ((d.stats.gpuLoad?.avg ?? 100) < 80) verdict = `Likely CPU or frame-cap limited: GPU averaged ${Math.round(d.stats.gpuLoad!.avg)}% load.`;
    else verdict = `Balanced: GPU-bound ${Math.round(gpuBoundPct)}% of the time.`;
  }
  if (wheaDelta && wheaDelta > 0) verdict += ` ${wheaDelta} WHEA hardware error${wheaDelta > 1 ? 's' : ''} logged.`;
  else if ((s.stutters ?? 0) <= 3 && nearLimitSec === 0) verdict = 'Smooth session. ' + verdict;
  return verdict;
}

/** Count a stretch of the session as gameplay or not, recount, and save. */
export async function setIncluded(d: SessionData, from: number, to: number, on: boolean): Promise<SessionData> {
  const g = d.gameplay;
  if (!g) return d;
  const inc = g.include.split('');
  for (let i = from; i < to; i++) inc[i] = on ? '1' : '0';
  const next = $state.snapshot(d) as SessionData;
  next.gameplay!.include = inc.join('');
  applyStats(next, next.series, inc.map((c) => c === '1'));
  if (d.summary.id !== 'demo') await saveSession(next);
  return next;
}

function downsample<T>(xs: T[]): T[] {
  if (xs.length <= MAX_POINTS) return xs;
  const step = xs.length / MAX_POINTS;
  return Array.from({ length: MAX_POINTS }, (_, i) => xs[Math.floor(i * step)]);
}

export function prettyGame(name: string): string {
  return name.replace(/\.exe$/i, '').replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/\s+/g, ' ').trim() || 'Game';
}

// ---------- persistence ----------

const LS = 'mitch-monitor.sessions.v1';

/** Returns false if it couldn't be saved (the error is logged). */
async function saveSession(d: SessionData): Promise<boolean> {
  if (inTauri) {
    return (await invokeSafe('save_session', { id: d.summary.id, summary: JSON.stringify(d.summary), data: JSON.stringify(d) })) !== null;
  }
  try {
    const all = JSON.parse(localStorage.getItem(LS) ?? '{}');
    all[d.summary.id] = d;
    localStorage.setItem(LS, JSON.stringify(all));
    return true;
  } catch (e) { console.error('save session', e); return false; }
}

/** Save sessions to a file Mitch picks. Returns where it went, or null if he cancelled. */
export async function exportSessions(sums: SessionSummary[]): Promise<string | null> {
  const name = exportFileName(sums);
  if (inTauri) {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<string | null>('export_sessions', { ids: sums.map((s) => s.id), fileName: name });
  }
  const all = JSON.parse(localStorage.getItem(LS) ?? '{}') as Record<string, SessionData>;
  const ds = sums.map((s) => all[s.id]).filter(Boolean);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bundle(ds)], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return name;
}

/** Add the sessions in these files. Sessions already in the app are left alone. */
export async function importSessions(files: File[]): Promise<{ added: number; already: number; problems: string[] }> {
  const have = new Set((await listSessions()).map((s) => s.id));
  let added = 0, already = 0;
  const problems: string[] = [];
  for (const f of files) {
    try {
      const { sessions, bad } = parseSessionFile(await f.text());
      if (bad) problems.push(`${f.name}: ${bad} session${bad === 1 ? '' : 's'} couldn't be read.`);
      for (const d of sessions) {
        if (have.has(d.summary.id)) { already++; continue; }
        if (!(await saveSession(d))) { problems.push(`${f.name}: couldn't save ${d.summary.game} (${new Date(d.summary.start).toLocaleDateString()}).`); continue; }
        have.add(d.summary.id);
        added++;
      }
    } catch (e) {
      problems.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { added, already, problems };
}

export async function listSessions(): Promise<SessionSummary[]> {
  let out: SessionSummary[];
  if (inTauri) {
    // one damaged file (e.g. from a crash mid-save) shouldn't hide every session
    out = ((await invokeSafe<string[]>('list_sessions')) ?? []).flatMap((s) => {
      try { return [JSON.parse(s) as SessionSummary]; } catch { return []; }
    });
  } else out = Object.values(JSON.parse(localStorage.getItem(LS) ?? '{}') as Record<string, SessionData>).map((d) => d.summary);
  return out.filter((s) => s && typeof s.id === 'string' && Number.isFinite(s.start)).sort((a, b) => b.start - a.start);
}

export async function loadSession(id: string): Promise<SessionData | null> {
  if (inTauri) {
    const s = await invokeSafe<string>('load_session', { id });
    try { return s ? JSON.parse(s) : null; } catch { return null; }
  }
  return (JSON.parse(localStorage.getItem(LS) ?? '{}') as Record<string, SessionData>)[id] ?? null;
}

export async function deleteSession(id: string) {
  if (inTauri) {
    await invokeSafe('delete_session', { id });
    return;
  }
  const all = JSON.parse(localStorage.getItem(LS) ?? '{}');
  delete all[id];
  localStorage.setItem(LS, JSON.stringify(all));
}

/** A believable example recap so the Sessions page is never empty in demo mode. */
export function demoSession(): SessionData {
  const n = 600;
  const start = Date.now() - 2 * 3600_000;
  const t = Array.from({ length: n }, (_, i) => start + i * 13_400);
  const w = (i: number, p: number) => Math.sin((i / p) * Math.PI * 2);
  const r = (a: number) => (Math.random() - 0.5) * 2 * a;
  const fps = t.map((_, i) => (i === 170 ? 64 : i === 500 ? 78 : 141 + w(i, 60) * 5 + r(6)));
  const mk = (f: (i: number) => number) => t.map((_, i) => Math.round(f(i) * 10) / 10);
  const series = {
    fps,
    frametime: fps.map((f) => 1000 / f),
    latency: mk(() => 22 + r(2)),
    cpuTemp: mk((i) => 60 + w(i, 80) * 3 + r(1)),
    gpuHot: mk((i) => 70 + w(i, 90) * 2 + r(1)),
    gpuTemp: mk((i) => 55 + w(i, 90) + r(0.5)),
    gpuMem: mk(() => 60 + r(1)),
    cpuPower: mk((i) => 84 + w(i, 30) * 8 + r(4)),
    gpuPower: mk((i) => 246 + w(i, 40) * 8 + r(4)),
    cpuClock: mk(() => 5262 + r(40)),
    gpuClock: mk(() => 3050 + r(30)),
    cpuLoad: mk(() => 41 + r(6)),
    gpuLoad: mk(() => 97 + r(3)),
    cpuVcore: mk(() => 1.29 + r(0.02)),
    ping: mk(() => 15 + r(3)),
  };
  const phase = t.map((_, i) => (i < 22 ? 'm' : i < 24 ? 'l' : i >= 330 && i < 338 ? 'm' : i >= 590 ? 'm' : 'p')).join('');
  t.forEach((_, i) => { if (phase[i] === 'm') fps[i] = 236 + r(3); if (phase[i] === 'l') fps[i] = 4; });
  series.frametime = fps.map((f) => 1000 / f);
  const gameplay: GameplayData = { n: [], s: [], b: [], ms: [], phase, include: phase.replace(/[^p]/g, '0').replace(/p/g, '1') };
  for (let i = 0; i < n; i++) {
    const f = fps[i], secs = 13.4;
    const frames = Math.round(f * secs);
    // a rare slow frame in play, regular hitches in menus
    const slow = phase[i] === 'p' ? Math.round(frames * 0.006) : Math.round(frames * 0.02);
    const ft = 1000 / f, bin = (ms: number) => Math.round(Math.log(ms / 0.5) / Math.log(1.01));
    const b = [bin(ft * 0.92), Math.round((frames - slow) / 2), bin(ft * 1.06), frames - slow - Math.round((frames - slow) / 2), bin(ft * (phase[i] === 'p' ? 1.35 : 6)), slow].map((x) => Math.max(0, x));
    const pairs = [[b[0], b[1]], [b[2], b[3]], [b[4], b[5]]].sort((x, y) => x[0] - y[0]).flat();
    gameplay.n.push(frames);
    gameplay.s.push(Math.round(secs * 1000));
    gameplay.b.push(pairs);
    gameplay.ms.push(13_400);
  }
  const agg = (xs: number[]) => ({ min: Math.min(...xs), max: Math.max(...xs), avg: xs.reduce((a, b) => a + b, 0) / xs.length });
  const stats = Object.fromEntries(Object.entries(series).map(([k, v]) => [k, agg(v)])) as SessionData['stats'];
  const demo: SessionData = {
    summary: {
      id: 'demo', game: 'Cyberpunk 2077', start, end: start + 2 * 3600_000 + 14 * 60_000,
      avgFps: 141, low1: 112, low01: 94, stutters: 2, cpuTempMax: stats.cpuTemp!.max, gpuTempMax: stats.gpuHot!.max,
      verdict: 'Smooth session. GPU-bound 96% of the time, CPU had headroom.', cpuName: 'Ryzen 7 9850X3D', gpuName: 'Radeon RX 9070 XT',
    },
    t, series, stats,
    health: { nearLimitSec: 0, nearLimitWhat: '', wheaDelta: 0, gpuBoundPct: 96, pingAvg: 15 },
    voltages: [
      { label: 'Ryzen 7 9850X3D · Vcore', min: 0.992, max: 1.326 },
      { label: 'Motherboard · CPU VDDIO / MC', min: 1.296, max: 1.296 },
    ],
    gameplay,
  };
  applyStats(demo, series, phase.split('').map((c) => c === 'p'));
  return demo;
}

export const recorder = new Recorder();
