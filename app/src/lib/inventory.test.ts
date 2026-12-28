import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { uniqueIds } from './inventory.ts';
import type { HardwareInfo } from './types.ts';

test('repeated sensor ids (LHM 0.9.6 on an RTX 50) are dropped, so keyed lists stay valid', () => {
  // a real RTX 5090 inventory from LHM 0.9.6: "/gpu-nvidia/0/load/3" twice
  const gpu: HardwareInfo = JSON.parse(readFileSync(new URL('./fixtures/rtx50-lhm096-gpu.json', import.meta.url), 'utf8'));
  const ids = gpu.sensors.map((s) => s.id);
  assert.notEqual(new Set(ids).size, ids.length, 'fixture has a repeat');
  const [out] = uniqueIds([gpu, gpu]).filter((h) => h.id === gpu.id);
  const outIds = out.sensors.map((s) => s.id);
  assert.equal(new Set(outIds).size, outIds.length);
  assert.equal(uniqueIds([gpu, gpu]).length, 1, 'repeated hardware dropped');
});
