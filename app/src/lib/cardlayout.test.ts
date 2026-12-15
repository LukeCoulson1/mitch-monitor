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
