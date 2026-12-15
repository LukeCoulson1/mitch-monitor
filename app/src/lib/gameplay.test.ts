import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countedByDefault, classify, fpsStats, mergeHist, blockRanges, segments, FH_BASE, FH_STEP, type FrameHist, type TickSignal } from './gameplay.ts';

const bin = (ms: number) => Math.round(Math.log(ms / FH_BASE) / Math.log(FH_STEP));

function sec(frames: number[]): FrameHist {
  const m = new Map<number, number>();
  for (const f of frames) m.set(bin(f), (m.get(bin(f)) ?? 0) + 1);
  const b: number[] = [];
  for (const [k, c] of [...m].sort((x, y) => x[0] - y[0])) b.push(k, c);
  return { n: frames.length, s: frames.reduce((a, x) => a + x, 0), b };
}

/** n one-second ticks of the same state */
function ticks(n: number, s: Partial<TickSignal>, start = 0): TickSignal[] {
  return Array.from({ length: n }, (_, i) => ({ t: (start + i) * 1000, fps: 140, fg: true, cursor: false, ...s }));
}
function seq(...parts: [number, Partial<TickSignal>][]): TickSignal[] {
  const out: TickSignal[] = [];
  for (const [n, s] of parts) out.push(...ticks(n, s, out.length));
  return out;
}
const str = (xs: string[]) => xs.join('');

test('lobby with a visible cursor is left out once the game shows it hides the cursor to play', () => {
  const ph = classify(seq([120, { cursor: true, fps: 240 }], [8, { fps: 3 }], [600, {}], [90, { cursor: true }]));
  assert.equal(str(ph), 'm'.repeat(120) + 'l'.repeat(8) + 'p'.repeat(600) + 'm'.repeat(90));
});

test('a short scoreboard or map peek and a brief hitch stay in gameplay', () => {
  const ph = classify(seq([300, {}], [4, { cursor: true }], [200, {}], [2, { fps: 4 }], [200, {}]));
  assert.ok(ph.every((p) => p === 'p'));
});

test('games that always show the cursor (strategy, MOBA) count as gameplay', () => {
  const ph = classify(seq([900, { cursor: true }]));
  assert.ok(ph.every((p) => p === 'p'));
});

test('alt-tab time is away, and a blip of hidden cursor between menus is not play', () => {
  const ph = classify(seq([200, {}], [30, { fg: false }], [60, { cursor: true }], [3, {}], [60, { cursor: true }], [200, {}]));
  assert.equal(str(ph.slice(200, 230)), 'a'.repeat(30));
  assert.equal(str(ph.slice(230, 353)), 'm'.repeat(123));
});

test('fps stats: average from frame times, lows from the slowest frames', () => {
  // 990 frames at 5 ms and 10 at 25 ms
  const h = sec([...Array(990).fill(5), ...Array(10).fill(25)]);
  const s = fpsStats(h);
  assert.ok(Math.abs(s.avg! - 1000 / ((990 * 5 + 250) / 1000)) < 0.01);
  assert.ok(Math.abs(s.low1! - 40) < 0.5, `low1 ${s.low1}`);
  assert.ok(Math.abs(s.low01! - 40) < 0.5);
  assert.equal(s.stutters, 0);
});

test('merging leaves the menu frames out of the gameplay lows', () => {
  const play = Array.from({ length: 60 }, () => sec(Array(140).fill(1000 / 140)));
  const menu = Array.from({ length: 60 }, () => sec([...Array(55).fill(1000 / 60), 80]));
  const all = fpsStats(mergeHist([...play, ...menu]));
  const game = fpsStats(mergeHist(play));
  assert.ok(Math.abs(game.avg! - 140) < 0.5);
  assert.ok(Math.abs(game.low1! - 140) < 2);
  assert.ok(all.low1! < 70, `with menus the 1% low drops to ${all.low1}`);
  assert.equal(all.stutters, 60);
});

test('blocks line up with downsampling and segments group them', () => {
  assert.deepEqual(blockRanges(3, 10), [[0, 1], [1, 2], [2, 3]]);
  const r = blockRanges(25, 10);
  assert.equal(r.length, 10);
  assert.equal(r[0][0], 0);
  assert.equal(r[9][1], 25);
  const seg = segments('mmppl', '00110', [1, 1, 1, 1, 1]);
  assert.deepEqual(seg.map((s) => [s.phase, s.on, s.from, s.to]), [['m', false, 0, 2], ['p', true, 2, 4], ['l', false, 4, 5]]);
});

test('a lobby edge snaps to the frame-rate step when the cursor lags behind it', () => {
  // match ends at 300 (fps jumps to a 240 fps lobby) but the cursor only shows 4 s later
  const ph = classify(seq([300, {}], [4, { fps: 240 }], [120, { cursor: true, fps: 240 }], [300, {}]));
  assert.equal(str(ph.slice(296, 306)), 'pppp' + 'mmmmmm');
  assert.equal(ph[299], 'p');
  assert.equal(ph[300], 'm');
});

test('cursor-less games: a start with a clearly different frame rate is probably a lobby, still counted', () => {
  const ph = classify(seq([90, { cursor: true, fps: 240 }], [700, { cursor: true }], [40, { cursor: true, fps: 60 }]));
  assert.equal(str(ph.slice(0, 90)), 'q'.repeat(90));
  assert.equal(ph[90], 'p');
  assert.equal(str(ph.slice(790)), 'q'.repeat(40));
  assert.ok(ph.every(countedByDefault));
});

test('a slow drift in frame rate is not a lobby', () => {
  // 200 fps early game sliding to 90 fps late game, no sharp step
  const t = Array.from({ length: 900 }, (_, i) => ({ t: i * 1000, fps: 200 - (110 * i) / 900, fg: true, cursor: true }));
  assert.ok(classify(t).every((p) => p === 'p'));
});

test('noisy frame rates: lobby still found, and no false lobbies in a steady noisy session', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 2;
  const noisy = (xs: TickSignal[]) => xs.map((x) => ({ ...x, fps: x.fps == null ? null : x.fps * (1 + rnd() * 0.12) + (rnd() > 0.97 ? -60 : 0) }));
  const withLobby = classify(noisy(seq([120, { cursor: true, fps: 230 }], [900, { cursor: true }])));
  const firstP = withLobby.indexOf('p');
  assert.ok(Math.abs(firstP - 120) <= 2, `lobby edge at ${firstP}`);
  for (let run = 0; run < 20; run++) {
    const steady = classify(noisy(seq([1200, { cursor: true, fps: 140 }])));
    assert.ok(steady.every((p) => p === 'p'), 'steady session marked as lobby');
  }
  const snapped = classify(noisy(seq([300, {}], [4, { fps: 240 }], [120, { cursor: true, fps: 240 }], [300, {}])));
  assert.ok(Math.abs(snapped.indexOf('m') - 300) <= 1, `snapped to ${snapped.indexOf('m')}`);
});
