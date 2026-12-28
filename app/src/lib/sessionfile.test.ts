import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bundle, parseSessionFile, exportFileName } from './sessionfile.ts';
import type { SessionData } from './sessions.svelte.ts';

const sess = (id: string, extra: object = {}): SessionData => ({
  summary: { id, game: 'Fortnite', start: Date.UTC(2026, 11, 16, 20), end: Date.UTC(2026, 11, 16, 21), avgFps: 230, low1: 110, low01: 45, stutters: 3,
    cpuTempMax: 74, gpuTempMax: 55, verdict: '', cpuName: 'Ryzen 7 9850X3D', gpuName: 'Radeon RX 9070 XT' },
  t: [0, 1000], series: { fps: [230, 231] }, stats: { fps: { min: 230, max: 231, avg: 230.5 } },
  health: { nearLimitSec: 0, nearLimitWhat: '', wheaDelta: 0, gpuBoundPct: 50, pingAvg: 12 }, voltages: [],
  ...extra,
});

test('a saved file reads back the same sessions', () => {
  const a = sess('2026-12-16T20-00-00-000Z'), b = sess('2026-12-17T20-00-00-000Z');
  const r = parseSessionFile(bundle([a, b]));
  assert.equal(r.bad, 0);
  assert.deepEqual(r.sessions, [a, b]);
});

test('a single session file copied from the data folder imports too, with missing parts filled in', () => {
  const old = sess('2026-12-01T20-00-00-000Z') as Partial<SessionData>;
  delete old.health; delete old.voltages;
  const r = parseSessionFile(JSON.stringify(old));
  assert.equal(r.sessions.length, 1);
  assert.deepEqual(r.sessions[0].voltages, []);
  assert.equal(r.sessions[0].health.gpuBoundPct, null);
});

test('bad sessions are skipped and counted; unsafe ids are refused', () => {
  const r = parseSessionFile(bundle([sess('ok-1'), sess('../../evil'), { nope: 1 } as unknown as SessionData]));
  assert.equal(r.sessions.length, 1);
  assert.equal(r.bad, 2);
});

test('files that are not session files give a readable error', () => {
  assert.throws(() => parseSessionFile('not json'), /isn't a Mitch Monitor session file/);
  assert.throws(() => parseSessionFile('{"hello":1}'), /isn't a Mitch Monitor session file/);
  assert.throws(() => parseSessionFile(bundle([{ x: 1 } as unknown as SessionData])), /No sessions/);
});

test('file names', () => {
  const s = sess('a').summary;
  assert.equal(exportFileName([{ ...s, game: 'Trespasser: "Dev" <64>' }]), 'Trespasser Dev 64 2026-12-16.mmsession');
  assert.equal(exportFileName([s, s, s], new Date(2026, 11, 28)), 'Mitch Monitor sessions 2026-12-28 (3).mmsession');
});
