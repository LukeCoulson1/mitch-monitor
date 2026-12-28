// Side-by-side numbers for two game sessions, e.g. the same game before and after a hardware swap.

import type { SessionData } from './sessions.svelte.ts';

/** Which way is better: up (higher), down (lower) or neither (just different). */
export type Better = 'up' | 'down' | 'none';

export interface CompareRow { label: string; a: number | null; b: number | null; unit: string; digits: number; better: Better; temp?: boolean }
export interface CompareGroup { name: string; rows: CompareRow[] }

const playHours = (d: SessionData) => (d.summary.playMs ?? d.summary.end - d.summary.start) / 3_600_000;

function fpsPerWatt(d: SessionData): number | null {
  const fps = d.summary.avgFps, w = d.stats.gpuPower?.avg;
  return fps != null && w != null && w > 0 ? fps / w : null;
}

export function compareGroups(a: SessionData, b: SessionData): CompareGroup[] {
  const row = (label: string, f: (d: SessionData) => number | null | undefined, unit: string, digits: number, better: Better, temp = false): CompareRow =>
    ({ label, a: f(a) ?? null, b: f(b) ?? null, unit, digits, better, temp });
  const perHour = (d: SessionData) => (d.summary.stutters == null || playHours(d) <= 0 ? null : d.summary.stutters / playHours(d));
  return [
    { name: 'Frame rate', rows: [
      row('Average FPS', (d) => d.summary.avgFps, '', 0, 'up'),
      row('1% low', (d) => d.summary.low1, '', 0, 'up'),
      row('0.1% low', (d) => d.summary.low01, '', 0, 'up'),
      row('Stutters per hour', perHour, '', 1, 'down'),
      row('Average frametime', (d) => d.stats.frametime?.avg, 'ms', 1, 'down'),
      row('Display latency', (d) => d.stats.latency?.avg, 'ms', 0, 'down'),
    ] },
    { name: 'GPU', rows: [
      row('Hot spot peak', (d) => d.stats.gpuHot?.max, '', 1, 'down', true),
      row('GPU temperature peak', (d) => d.stats.gpuTemp?.max, '', 1, 'down', true),
      row('Memory temperature peak', (d) => d.stats.gpuMem?.max, '', 1, 'down', true),
      row('Power average', (d) => d.stats.gpuPower?.avg, 'W', 0, 'none'),
      row('FPS per GPU watt', fpsPerWatt, '', 2, 'up'),
      row('Clock average', (d) => d.stats.gpuClock?.avg, 'MHz', 0, 'none'),
      row('GPU-bound', (d) => d.health.gpuBoundPct, '%', 0, 'none'),
    ] },
    { name: 'CPU', rows: [
      row('Temperature peak', (d) => d.stats.cpuTemp?.max, '', 1, 'down', true),
      row('Temperature average', (d) => d.stats.cpuTemp?.avg, '', 1, 'down', true),
      row('Power average', (d) => d.stats.cpuPower?.avg, 'W', 0, 'none'),
      row('Clock average', (d) => d.stats.cpuClock?.avg, 'MHz', 0, 'none'),
      row('Load average', (d) => d.stats.cpuLoad?.avg, '%', 0, 'none'),
    ] },
  ];
}

/** Change from A to B, as a percentage for frame rates and power, or a plain difference for temperatures. */
export function delta(r: CompareRow): { text: string; good: boolean | null } | null {
  if (r.a == null || r.b == null) return null;
  const d = r.b - r.a;
  const pct = !r.temp && r.a !== 0 && r.unit !== '%' && r.unit !== 'ms';
  const num = pct ? ((100 * d) / Math.abs(r.a)).toFixed(Math.abs(d / r.a) < 0.1 ? 1 : 0) : d.toFixed(r.digits);
  // anything that rounds to zero at the shown precision reads "same" and isn't coloured
  if (Number(num) === 0) return { text: 'same', good: null };
  const text = `${d > 0 ? '+' : ''}${num}${pct ? '%' : r.temp ? '°' : r.unit ? ' ' + r.unit : ''}`;
  const tiny = Math.abs(d) <= (r.temp ? 0.5 : Math.abs(r.a) * 0.01);
  const good = r.better === 'none' || tiny ? null : (d > 0) === (r.better === 'up');
  return { text, good };
}

/** Things that make the two sessions less comparable, in plain words. */
export function caveats(a: SessionData, b: SessionData): string[] {
  const out: string[] = [];
  if (a.summary.game !== b.summary.game) out.push(`These are different games (${a.summary.game} and ${b.summary.game}), so frame rates aren't directly comparable.`);
  for (const [n, d] of [['first', a], ['second', b]] as const)
    if (!d.gameplay) out.push(`The ${n} session is from before Mitch Monitor 0.1.3, so its FPS includes menus and loading screens.`);
  const short = [a, b].filter((d) => playHours(d) * 60 < 5);
  if (short.length) out.push('A session with under 5 minutes of gameplay gives rough numbers.');
  return out;
}

/** "Ryzen 7 9850X3D + Radeon RX 9070 XT" */
export const rigOf = (d: SessionData) => [d.summary.cpuName, d.summary.gpuName].filter(Boolean).join(' + ') || 'Unknown setup';
