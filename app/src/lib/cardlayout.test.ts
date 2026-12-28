import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applySaved, moveCard, pack } from './cardlayout.ts';
import { placeRow } from './cardlayout.ts';

test('moveCard moves within and across columns', () => {
  const cols = [['cpu', 'sys'], ['gpu', 'mem'], ['mb', 'ssd']];
  assert.deepEqual(moveCard(cols, 'sys', 0, 0), [['sys', 'cpu'], ['gpu', 'mem'], ['mb', 'ssd']]);
  assert.deepEqual(moveCard(cols, 'cpu', 2, 1), [['sys'], ['gpu', 'mem'], ['mb', 'cpu', 'ssd']]);
  assert.deepEqual(moveCard(cols, 'gpu', 1, 99), [['cpu', 'sys'], ['mem', 'gpu'], ['mb', 'ssd']]);
});

test('saved layout survives a hardware swap', () => {
  const saved = [['gpu', 'cpu'], ['mb'], ['sys', 'oldssd']];
  const fallback = [['cpu', 'sys'], ['gpu', 'gpu2'], ['mb', 'ssd']];
  const out = applySaved(saved, ['cpu', 'sys', 'gpu', 'gpu2', 'mb', 'ssd'], fallback, 3);
  // removed drive is gone, new GPU joins its default column, new drive joins its default column
  assert.deepEqual(out, [['gpu', 'cpu'], ['mb', 'gpu2'], ['sys', 'ssd']]);
});

test('no saved layout uses the default', () => {
  assert.deepEqual(applySaved(undefined, ['a', 'b'], [['a'], ['b']], 2), [['a'], ['b']]);
});

test('pack balances by height', () => {
  const h: Record<string, number> = { a: 500, b: 100, c: 100, d: 100 };
  assert.deepEqual(pack(['a', 'b', 'c', 'd'], 2, (id) => h[id]), [['a'], ['b', 'c', 'd']]);
});

test('placeRow adds, moves and clamps', () => {
  assert.deepEqual(placeRow(['a', 'b'], 'c', 1), ['a', 'c', 'b']);
  assert.deepEqual(placeRow(['a', 'b', 'c'], 'a', 2), ['b', 'c', 'a']);
  assert.deepEqual(placeRow(['a', 'b', 'c'], 'c', 0), ['c', 'a', 'b']);
  assert.deepEqual(placeRow([], 'x', 5), ['x']);
});

test('new hardware takes the slot of the part it replaced', () => {
  // saved on an AMD rig, then the CPU and GPU were swapped for Intel + NVIDIA
  const saved = [['/mm/system', '/amdcpu/0'], ['/gpu-amd/0', 'memory'], ['/motherboard', 'storage']];
  const fallback = [['/intelcpu/0', '/mm/system'], ['/gpu-nvidia/0', 'memory'], ['/motherboard', 'storage']];
  const existing = fallback.flat();
  assert.deepEqual(applySaved(saved, existing, fallback, 3),
    [['/mm/system', '/intelcpu/0'], ['/gpu-nvidia/0', 'memory'], ['/motherboard', 'storage']]);
  // a second GPU added later still goes where the default layout puts it
  const two = applySaved(saved, [...existing, '/gpu-intel/0'], [...fallback.slice(0, 2), [...fallback[2], '/gpu-intel/0']], 3);
  assert.deepEqual(two[1], ['/gpu-nvidia/0', 'memory']);
  assert.deepEqual(two[2], ['/motherboard', 'storage', '/gpu-intel/0']);
});
