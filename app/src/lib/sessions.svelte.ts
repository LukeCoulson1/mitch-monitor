// Records a game session while PresentMon is capturing, then saves a recap.

import { monitor } from './store.svelte.ts';
import { invokeSafe, inTauri } from './source.ts';
import { limitsFor } from './curate.ts';
import { notify } from './alerts.ts';
import type { KeySensors } from './curate.ts';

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
}

export interface SessionData {
  summary: SessionSummary;
  t: number[];
  series: Partial<Record<SeriesKey, (number | null)[]>>;
  stats: Partial<Record<SeriesKey, Agg>>;
  health: { nearLimitSec: number; nearLimitWhat: string; wheaDelta: number | null; gpuBoundPct: number | null; pingAvg: number | null };
  voltages: { label: string; min: number; max: number }[];
}

const MAX_POINTS = 1200;
const MIN_SESSION_MS = 60_000;

class Recorder {
  current = $state<{ pid: number; game: string; start: number } | null>(null);
  lastSaved = $state<SessionSummary | null>(null);
  private t: number[] = [];
  private series: Record<string, (number | null)[]> = {};
  private volt: Record<string, { min: number; max: number }> = {};
  private nearLimit = 0;
  private nearWhat: Record<string, number> = {};
  private wheaStart: number | null = null;

  start() {
    monitor.onTick(() => this.onTick());
  }

  private onTick() {
    const g = monitor.game;
    const live = g && g.capturing && g.pid > 0;
    if (this.current && (!live || g!.pid !== this.current.pid)) void this.finish();
    if (live && !this.current) this.begin(g!.pid, g!.name, g!.since || Date.now());
    if (this.current) this.sample();
  }

  private begin(pid: number, game: string, since: number) {
    this.current = { pid, game, start: Math.min(since, Date.now()) };
    this.t = [];
    this.series = {};
    this.volt = {};
    this.nearLimit = 0;
    this.nearWhat = {};
    this.wheaStart = monitor.value(monitor.layout?.key.whea);
  }

  private sample() {
    const key = monitor.layout?.key;
    if (!key) return;
    this.t.push(Date.now());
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
    if (!cur) return;
    const end = Date.now();
    if (end - cur.start < MIN_SESSION_MS || this.t.length < 30) return;

    const key = monitor.layout?.key ?? {};
    const lastOf = (id?: string) => {
      const s = monitor.series(id);
      for (let i = s.length - 1; i >= 0; i--) if (Number.isFinite(s[i])) return s[i];
      return null;
    };

    const stats: SessionData['stats'] = {};
    for (const k of SERIES) {
      const xs = (this.series[k] ?? []).filter((x): x is number => x != null && Number.isFinite(x));
      if (xs.length) stats[k] = { min: Math.min(...xs), max: Math.max(...xs), avg: xs.reduce((a, b) => a + b, 0) / xs.length };
    }
    const gl = (this.series.gpuLoad ?? []).filter((x): x is number => x != null);
    const gpuBoundPct = gl.length ? (100 * gl.filter((x) => x >= 95).length) / gl.length : null;
    const wheaNow = monitor.value(key.whea);
    const wheaDelta = wheaNow != null && this.wheaStart != null ? wheaNow - this.wheaStart : null;

    const avgFps = lastOf(key.avgFps) ?? stats.fps?.avg ?? null;
    const low1 = lastOf(key.low1);
    const low01 = lastOf(key.low01);
    const stutters = lastOf(key.stutters);

    let verdict = 'Session recorded.';
    if (gpuBoundPct != null && avgFps != null) {
      if (gpuBoundPct >= 75) verdict = `GPU-bound ${Math.round(gpuBoundPct)}% of the time, CPU had headroom.`;
      else if ((stats.gpuLoad?.avg ?? 100) < 80) verdict = `Likely CPU or frame-cap limited: GPU averaged ${Math.round(stats.gpuLoad!.avg)}% load.`;
      else verdict = `Balanced: GPU-bound ${Math.round(gpuBoundPct)}% of the time.`;
    }
    if (wheaDelta && wheaDelta > 0) verdict += ` ${wheaDelta} WHEA hardware error${wheaDelta > 1 ? 's' : ''} logged.`;
    else if ((stutters ?? 0) <= 3 && this.nearLimit === 0) verdict = 'Smooth session. ' + verdict;

    const nearTop = Object.entries(this.nearWhat).sort((a, b) => b[1] - a[1])[0];
    const id = `${new Date(cur.start).toISOString().replace(/[:.]/g, '-')}`;
    const summary: SessionSummary = {
      id,
      game: prettyGame(cur.game),
      start: cur.start,
      end,
      avgFps, low1, low01, stutters,
      cpuTempMax: stats.cpuTemp?.max ?? null,
      gpuTempMax: (stats.gpuHot ?? stats.gpuTemp)?.max ?? null,
      verdict,
      cpuName: key.cpuName ?? 'CPU',
      gpuName: key.gpuName ?? 'GPU',
    };

    const data: SessionData = {
      summary,
      t: downsample(this.t),
      series: Object.fromEntries(Object.entries(this.series).map(([k, v]) => [k, downsample(v)])),
      stats,
      health: { nearLimitSec: this.nearLimit, nearLimitWhat: nearTop?.[0] ?? '', wheaDelta, gpuBoundPct, pingAvg: stats.ping?.avg ?? null },
      voltages: Object.entries(this.volt).map(([label, a]) => ({ label, ...a })),
    };

    await saveSession(data);
    this.lastSaved = summary;
    notify('Recap ready', `${summary.game}: ${avgFps ? Math.round(avgFps) + ' fps average' : 'session saved'}${low1 ? `, 1% low ${Math.round(low1)}` : ''}.`);
  }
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

async function saveSession(d: SessionData) {
  if (inTauri) {
    await invokeSafe('save_session', { id: d.summary.id, summary: JSON.stringify(d.summary), data: JSON.stringify(d) });
    return;
  }
  const all = JSON.parse(localStorage.getItem(LS) ?? '{}');
  all[d.summary.id] = d;
  localStorage.setItem(LS, JSON.stringify(all));
}

export async function listSessions(): Promise<SessionSummary[]> {
  let out: SessionSummary[];
  if (inTauri) out = ((await invokeSafe<string[]>('list_sessions')) ?? []).map((s) => JSON.parse(s));
  else out = Object.values(JSON.parse(localStorage.getItem(LS) ?? '{}') as Record<string, SessionData>).map((d) => d.summary);
  return out.sort((a, b) => b.start - a.start);
}

export async function loadSession(id: string): Promise<SessionData | null> {
  if (inTauri) {
    const s = await invokeSafe<string>('load_session', { id });
    return s ? JSON.parse(s) : null;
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
  const agg = (xs: number[]) => ({ min: Math.min(...xs), max: Math.max(...xs), avg: xs.reduce((a, b) => a + b, 0) / xs.length });
  const stats = Object.fromEntries(Object.entries(series).map(([k, v]) => [k, agg(v)])) as SessionData['stats'];
  return {
    summary: {
      id: 'demo', game: 'Cyberpunk 2077', start, end: start + 2 * 3600_000 + 14 * 60_000,
      avgFps: 141, low1: 112, low01: 94, stutters: 2, cpuTempMax: stats.cpuTemp!.max, gpuTempMax: stats.gpuHot!.max,
      verdict: 'Smooth session. GPU-bound 96% of the time, CPU had headroom.', cpuName: 'Ryzen 7 9850X3D', gpuName: 'Radeon RX 9070 XT',
    },
    t, series, stats,
    health: { nearLimitSec: 0, nearLimitWhat: '', wheaDelta: 0, gpuBoundPct: 96, pingAvg: 15 },
    voltages: [
      { label: 'Ryzen 7 9850X3D · VDDCR_VDD (SVI TFN)', min: 1.005, max: 1.338 },
      { label: 'Ryzen 7 9850X3D · VDDCR_SOC (SVI TFN)', min: 1.236, max: 1.24 },
      { label: 'Motherboard · CPU VDDIO / MC', min: 1.296, max: 1.296 },
    ],
  };
}

export const recorder = new Recorder();
