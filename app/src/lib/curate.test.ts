import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLayout, defaultVisible, isBogus, prettyLabel } from './curate.ts';
import { startMock } from './mock.ts';
import type { HardwareInfo } from './types.ts';

function mockInventory(): HardwareInfo[] {
  let inv: HardwareInfo[] = [];
  const stop = startMock((m) => {
    if (m.type === 'inventory') inv = m.hardware;
  });
  stop();
  return inv;
}

const intel: HardwareInfo[] = JSON.parse(readFileSync(new URL('./fixtures/intel-nvidia-inventory.json', import.meta.url), 'utf8'));

test("AMD demo rig: CPU, GPU and the key sensors are found", () => {
  const L = buildLayout(mockInventory(), defaultVisible);
  assert.match(L.key.cpuName ?? '', /9850X3D/);
  assert.match(L.key.gpuName ?? '', /9070 XT/);
  for (const k of ['cpuTemp', 'cpuPower', 'cpuClock', 'cpuVcore', 'gpuTemp', 'gpuHot', 'gpuPower', 'fps', 'low1', 'ping'] as const)
    assert.ok(L.key[k], `key sensor ${k}`);
  const cpu = Object.values(L.panels).find((p) => p.title.includes('9850X3D'))!;
  assert.equal(cpu.cores?.length, 8, 'eight core tiles');
  const rows = cpu.groups.flatMap((g) => g.rows.map((r) => r.label));
  for (const want of ['FCLK', 'UCLK', 'VDDCR_VDD', 'VDDCR_SOC']) assert.ok(rows.includes(want), `CPU row ${want}`);
  assert.equal(L.columns.length, 3);
});

test('Intel + NVIDIA rig (real sensor inventory) still gets a full Overview', () => {
  const L = buildLayout(intel, defaultVisible);
  assert.match(L.key.cpuName ?? '', /14900KS/);
  assert.match(L.key.gpuName ?? '', /5090/);
  for (const k of ['cpuTemp', 'cpuPower', 'cpuClock', 'gpuTemp', 'gpuPower'] as const) assert.ok(L.key[k], `key sensor ${k}`);
  const cpu = Object.values(L.panels).find((p) => p.title.includes('14900KS'))!;
  assert.ok((cpu.cores?.length ?? 0) >= 24, 'all P and E cores');
  const mb = Object.values(L.panels).find((p) => /GODLIKE/i.test(p.title + (p.sub ?? '')));
  assert.ok(mb && mb.groups.some((g) => g.rows.length > 0), 'motherboard panel with sensors');
  const all = Object.values(L.panels).flatMap((p) => p.groups.flatMap((g) => g.rows));
  assert.ok(all.length > 40, `plenty of rows (${all.length})`);
  // no row is listed twice in the same panel
  for (const p of Object.values(L.panels)) {
    const ids = p.groups.flatMap((g) => g.rows.map((r) => r.id));
    assert.equal(new Set(ids).size, ids.length, `duplicate rows in ${p.title}`);
  }
});

test('bogus SuperIO readings are ignored', () => {
  const s = { id: 'x', name: 'Temperature #5', type: 'Temperature', unit: '°C', index: 0 };
  assert.ok(isBogus(s, -40));
  assert.ok(isBogus(s, 255));
  assert.ok(!isBogus(s, 45));
});

test('labels are friendly', () => {
  const inv = mockInventory();
  const cpu = inv.find((h) => h.kind === 'Cpu')!;
  const vdd = cpu.sensors.find((s) => s.name === 'Core (SVI2 TFN)' && s.type === 'Voltage')!;
  assert.equal(prettyLabel(cpu, vdd), 'VDDCR_VDD');
});
