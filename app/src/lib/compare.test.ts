import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareGroups, delta, caveats, rigOf } from './compare.ts';
import type { SessionData } from './sessions.svelte.ts';

function session(over: { game?: string; cpu?: string; gpu?: string; avgFps?: number; low1?: number; hot?: number; power?: number; play?: number; stutters?: number; gameplay?: boolean }): SessionData {
  const play = (over.play ?? 60) * 60_000;
  return {
    summary: { id: 'x', game: over.game ?? 'Fortnite', start: 0, end: play, avgFps: over.avgFps ?? 140, low1: over.low1 ?? 90, low01: 60, stutters: over.stutters ?? 2,
      cpuTempMax: 70, gpuTempMax: 70, verdict: '', cpuName: over.cpu ?? 'Ryzen 7 9850X3D', gpuName: over.gpu ?? 'Radeon RX 9070 XT', playMs: play },
    t: [], series: {},
    stats: { gpuHot: { min: 40, max: over.hot ?? 80, avg: 70 }, gpuPower: { min: 100, max: 300, avg: over.power ?? 280 } },
    health: { nearLimitSec: 0, nearLimitWhat: '', wheaDelta: 0, gpuBoundPct: 90, pingAvg: 12 },
    voltages: [],
    ...(over.gameplay === false ? {} : { gameplay: { n: [], s: [], b: [], ms: [], phase: '', include: '' } }),
  };
}

test('old setup vs new: FPS up is green, hot spot up is red, power is neutral', () => {
  const a = session({});
  const b = session({ cpu: 'Core i9-14900KS', gpu: 'GeForce RTX 5080', avgFps: 175, low1: 99, hot: 84, power: 300 });
  const rows = Object.fromEntries(compareGroups(a, b).flatMap((g) => g.rows.map((r) => [`${g.name} ${r.label}`, r])));
  assert.deepEqual(delta(rows['Frame rate Average FPS']), { text: '+25%', good: true });
  assert.deepEqual(delta(rows['Frame rate 1% low']), { text: '+10%', good: true });
  assert.deepEqual(delta(rows['GPU Hot spot peak']), { text: '+4.0°', good: false });
  assert.equal(delta(rows['GPU Power average'])!.good, null);
  // 140/280 = 0.50 → 175/300 = 0.58 FPS per watt: better
  assert.equal(delta(rows['GPU FPS per GPU watt'])!.good, true);
  assert.equal(rigOf(b), 'Core i9-14900KS + GeForce RTX 5080');
});

test('stutters are compared per hour of gameplay, and tiny changes are not coloured', () => {
  const a = session({ stutters: 4, play: 120 });
  const b = session({ stutters: 2, play: 60, avgFps: 140.5 });
  const rows = Object.fromEntries(compareGroups(a, b).flatMap((g) => g.rows).map((r) => [r.label, r]));
  assert.equal(rows['Stutters per hour'].a, 2);
  assert.equal(rows['Stutters per hour'].b, 2);
  assert.equal(delta(rows['Average FPS'])!.good, null);
});

test('caveats: different games, sessions from before gameplay-only stats, very short sessions', () => {
  assert.deepEqual(caveats(session({}), session({})), []);
  const c = caveats(session({ game: 'cod' }), session({ gameplay: false, play: 3 }));
  assert.equal(c.length, 3);
  assert.match(c[0], /different games/);
  assert.match(c[1], /second session is from before/);
});

test('changes that round to zero read "same", without a colour', () => {
  const row = { label: 'Display latency', a: 1.0, b: 1.3, unit: 'ms', digits: 0, better: 'down' as const };
  assert.deepEqual(delta(row), { text: 'same', good: null });
  assert.deepEqual(delta({ ...row, label: 'Load', a: 29.2, b: 28.9, unit: '%', better: 'none' as const }), { text: 'same', good: null });
});
