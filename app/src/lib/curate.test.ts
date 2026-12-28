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
  for (const want of ['FCLK', 'UCLK', 'Vcore']) assert.ok(rows.includes(want), `CPU row ${want}`);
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
  const vdd = { id: 'x', name: 'Core (SVI2 TFN)', type: 'Voltage', unit: 'V', index: 0 };
  assert.equal(prettyLabel(cpu, vdd), 'VDDCR_VDD');
});

test('Ryzen 7000/9000: Vcore comes from the motherboard sensor chip and leads the CPU voltages', () => {
  const inv = mockInventory();
  const board = inv.find((h) => h.kind === 'SuperIO')!.sensors.find((s) => s.name === 'Vcore')!;
  const L = buildLayout(inv, defaultVisible);
  assert.equal(L.key.cpuVcore, board.id);
  const cpu = Object.values(L.panels).find((p) => p.title.includes('9850X3D'))!;
  const volts = cpu.groups.find((g) => g.name === 'Voltages')!;
  assert.equal(volts.rows[0].id, board.id);
  assert.equal(volts.rows[0].label, 'Vcore');
});

test('Intel: the CPU reports its own Vcore, so the board one is not borrowed', () => {
  const L = buildLayout(intel, defaultVisible);
  const cpuHw = intel.find((h) => h.kind === 'Cpu')!;
  const own = cpuHw.sensors.find((s) => s.type === 'Voltage' && s.name === 'CPU Core')!;
  assert.equal(L.key.cpuVcore, own.id);
  const cpu = Object.values(L.panels).find((p) => p.title.includes('14900KS'))!;
  const ids = cpu.groups.flatMap((g) => g.rows.map((r) => r.id));
  assert.ok(ids.includes(own.id));
  assert.ok(!ids.some((id) => !id.startsWith(cpuHw.id)), 'no rows from other hardware');
});

test('RTX 50 on LHM 0.9.7: the hot spot drives the GPU ring; per-zone and per-chip temps stay off the Overview', () => {
  const L = buildLayout(intel, defaultVisible);
  const gpuHw = intel.find((h) => h.kind === 'GpuNvidia')!;
  const hot = gpuHw.sensors.find((s) => s.type === 'Temperature' && s.name === 'GPU Hot Spot')!;
  assert.equal(L.key.gpuHot, hot.id);
  const gpu = Object.values(L.panels).find((p) => p.title.includes('5090'))!;
  assert.equal(gpu.ring?.temp, hot.id);
  const labels = gpu.groups.flatMap((g) => g.rows.map((r) => r.label));
  assert.ok(labels.includes('Hot spot'));
  assert.ok(!labels.some((l) => /#\d+/.test(l)), `no numbered zones: ${labels.join(', ')}`);
  const mem = Object.values(L.panels).find((p) => p.id === 'memory')!;
  const memLabels = mem.groups.flatMap((g) => g.rows.map((r) => r.label));
  assert.ok(memLabels.includes('VDD (PMIC)') && memLabels.includes('VDDQ (PMIC)'), memLabels.join(', '));
});

test('DIMM groups are named by slot on LHM 0.9.7, and only the main PMIC rails show', () => {
  const dimm: HardwareInfo = { id: '/memory/dimm/3', kind: 'Memory', name: 'F5-6400J3239G32G', parent: null, sensors: [
    { id: '/memory/dimm/3/voltage/0', name: 'VDD (SWA) Voltage', type: 'Voltage', unit: 'V', index: 0 },
    { id: '/memory/dimm/3/voltage/1', name: 'VIN Voltage', type: 'Voltage', unit: 'V', index: 1 },
    { id: '/memory/dimm/3/voltage/2', name: '1.8V VOut Voltage', type: 'Voltage', unit: 'V', index: 2 },
    { id: '/memory/dimm/3/voltage/3', name: 'VPP (SWC) Voltage', type: 'Voltage', unit: 'V', index: 3 },
  ] };
  const L = buildLayout([dimm], defaultVisible);
  const g = L.panels['memory'].groups[0];
  assert.equal(g.name, 'DIMM #3 · F5-6400J3239G32G');
  assert.deepEqual(g.rows.map((r) => r.label), ['VDD (PMIC)', 'VPP (PMIC)']);
});
