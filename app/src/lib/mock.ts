// Demo data used when the UI runs outside the Tauri shell (npm run dev) or with ?demo.
// A sample AMD gaming PC, using LibreHardwareMonitor 0.9.6 sensor names.

import type { GameStatus, HardwareInfo, SensorInfo, ServiceMessage } from './types.ts';
import { FH_BASE, FH_STEP, type FrameHist } from './gameplay.ts';

type Gen = (t: number, gaming: number) => number | null;

interface MockSensor extends SensorInfo {
  gen: Gen;
}

const UNITS: Record<string, string> = {
  Temperature: '°C', Voltage: 'V', Clock: 'MHz', Power: 'W', Load: '%', Fan: 'RPM', Data: 'GB', SmallData: 'MB',
  Current: 'A', Level: '%', Latency: 'ms', Fps: 'FPS', Count: '', Throughput: 'B/s', Timing: 'ns', Control: '%',
};

const noise = (amp: number) => (Math.random() - 0.5) * 2 * amp;
const wave = (t: number, period: number) => Math.sin((t / period) * Math.PI * 2);
const mix = (idle: number, load: number, g: number) => idle + (load - idle) * g;

function hw(id: string, kind: string, name: string, parent: string | null, sensors: [string, string, Gen][]): { info: HardwareInfo; gens: MockSensor[] } {
  const counters: Record<string, number> = {};
  const gens: MockSensor[] = sensors.map(([type, nm, gen]) => {
    const i = (counters[type] = (counters[type] ?? -1) + 1);
    return { id: `${id}/${type.toLowerCase()}/${i}`, name: nm, type, unit: UNITS[type] ?? '', index: i, gen };
  });
  return { info: { id, parent, kind, name, sensors: gens.map(({ gen, ...s }) => { void gen; return s; }) }, gens };
}

const rank = [1, 3, 1, 5, 2, 4, 6, 7];

/** The demo game spends 40 s of every 150 s in a lobby (cursor showing, menu frame rate). */
const inMenu = (t: number) => (t + 40) % 150 > 110;

/** A believable second of frames around `fps`, as the service's log histogram. */
function framesFor(fps: number, menu: boolean): FrameHist {
  const n = Math.max(1, Math.round(fps));
  const bins = new Map<number, number>();
  let s = 0;
  for (let i = 0; i < n; i++) {
    let ft = (1000 / fps) * (1 + noise(0.07));
    if (menu ? i === 0 && Math.random() < 0.4 : Math.random() < 0.004) ft *= menu ? 9 : 2.2;
    s += ft;
    const b = Math.round(Math.log(ft / FH_BASE) / Math.log(FH_STEP));
    bins.set(b, (bins.get(b) ?? 0) + 1);
  }
  const b: number[] = [];
  for (const [k, c] of [...bins].sort((x, y) => x[0] - y[0])) b.push(k, c);
  return { n, s: Math.round(s * 100) / 100, b };
}

function buildRig() {
  const cpu = hw('/amdcpu/0', 'Cpu', 'AMD Ryzen 7 9850X3D', null, [
    ['Temperature', 'Core (Tctl/Tdie)', (t, g) => mix(44, 64, g) + wave(t, 40) * 2 + noise(0.6)],
    ['Temperature', 'CCD1 (Tdie)', (t, g) => mix(42, 62, g) + wave(t, 40) * 2 + noise(0.8)],
    ['Temperature', 'CCDs Average (Tdie)', (t, g) => mix(42, 61, g) + wave(t, 40) * 2 + noise(0.5)],
    ...Array.from({ length: 8 }, (_, i) => ['Temperature', `Core #${i + 1}`, (t: number, g: number) => mix(40, 58 - rank[i], g) + noise(1.5)] as [string, string, Gen]),
    ['Voltage', 'Core (SVI2 TFN)', (_t, g) => mix(1.01, 1.30, g) + noise(0.01)],
    ['Voltage', 'SoC (SVI2 TFN)', () => 1.239 + noise(0.001)],
    ...Array.from({ length: 8 }, (_, i) => ['Voltage', `Core #${i + 1} VID`, (_t: number, g: number) => mix(0.9, 1.316, g) + noise(0.02)] as [string, string, Gen]),
    ['Current', 'TDC', (_t, g) => mix(18, 62, g) + noise(3)],
    ['Current', 'EDC', (_t, g) => mix(40, 118, g) + noise(6)],
    ['Power', 'Package', (t, g) => mix(32, 86, g) + wave(t, 13) * 6 + noise(3)],
    ['Power', 'SoC', (_t, g) => mix(9, 14, g) + noise(0.4)],
    ...Array.from({ length: 8 }, (_, i) => ['Clock', `Core #${i + 1}`, (_t: number, g: number) => Math.min(5625, mix(3600, 5560 - rank[i] * 28, g) + noise(40))] as [string, string, Gen]),
    ...Array.from({ length: 8 }, (_, i) => ['Clock', `Core #${i + 1} (Effective)`, (_t: number, g: number) => mix(1200, 5520 - rank[i] * 40, g) + noise(60)] as [string, string, Gen]),
    ['Clock', 'Cores (Average Effective)', (_t, g) => mix(1500, 5262, g) + noise(30)],
    ['Clock', 'Fabric', () => 2000],
    ['Clock', 'Uncore', () => 3000],
    ['Clock', 'Memory', () => 3000],
    ['Clock', 'Bus Speed', () => 100],
    ['Load', 'CPU Total', (t, g) => mix(3, 41, g) + wave(t, 9) * 6 + noise(3)],
    ...Array.from({ length: 16 }, (_, i) => ['Load', `CPU Core #${(i >> 1) + 1} Thread #${(i & 1) + 1}`, (_t: number, g: number) => Math.max(0, mix(2, 45, g) + noise(15))] as [string, string, Gen]),
  ]);

  const gpu = hw('/gpu-amd/0', 'GpuAmd', 'AMD Radeon RX 9070 XT', null, [
    ['Temperature', 'GPU Core', (t, g) => mix(31, 56, g) + wave(t, 60) + noise(0.4)],
    ['Temperature', 'GPU Hot Spot', (t, g) => mix(33, 71, g) + wave(t, 60) * 1.5 + noise(0.8)],
    ['Temperature', 'GPU Memory', (t, g) => mix(32, 60, g) + noise(0.4)],
    ['Clock', 'GPU Core', (_t, g) => mix(12, 3040, g) + noise(25)],
    ['Clock', 'GPU Memory', (_t, g) => mix(96, 2518, g)],
    ['Power', 'GPU PPT', (t, g) => mix(18, 222, g) + wave(t, 17) * 8 + noise(4)],
    ['Power', 'GPU Package', (t, g) => mix(28, 249, g) + wave(t, 17) * 9 + noise(4)],
    ['Fan', 'GPU Fan', (_t, g) => mix(0, 1340, g) + noise(10)],
    ['Voltage', 'GPU Core', (_t, g) => mix(0.05, 1.05, g) + noise(0.01)],
    ['Load', 'GPU Core', (_t, g) => Math.min(100, mix(1, 97, g) + noise(2))],
    ['SmallData', 'GPU Memory Used', (_t, g) => mix(1100, 9800, g)],
    ['SmallData', 'GPU Memory Total', () => 16304],
  ]);

  const igpu = hw('/gpu-amd/1', 'GpuAmd', 'AMD Radeon(TM) Graphics', null, [
    ['Temperature', 'GPU Core', () => 40 + noise(1)],
    ['Load', 'GPU Core', () => 0],
  ]);

  const mb = hw('/motherboard', 'Motherboard', 'ASUS TUF GAMING B850I WIFI NEO', null, []);
  const sio = hw('/lpc/nct6701d/0', 'SuperIO', 'Nuvoton NCT6701D', '/motherboard', [
    ['Temperature', 'Motherboard', (_t, g) => mix(29, 35, g) + noise(0.3)],
    ['Temperature', 'CPU Package', (_t, g) => mix(44, 61, g) + noise(0.6)],
    ['Temperature', 'CPU', (_t, g) => mix(36, 50, g) + noise(0.5)],
    ['Temperature', 'Temperature #4', () => -40],
    ['Voltage', 'Vcore', (_t, g) => mix(0.99, 1.312, g) + noise(0.01)],
    ['Voltage', 'CPU VDDIO / MC', () => 1.296],
    ['Voltage', 'CPU SOC', () => 1.28 + noise(0.002)],
    ['Voltage', '+12V', () => 12.072 + noise(0.02)],
    ['Voltage', '+5V', () => 5.04 + noise(0.01)],
    ['Voltage', '+3.3V', () => 3.312 + noise(0.005)],
    ['Fan', 'Chassis1', () => 914 + noise(3)],
    ['Fan', 'CPU', (_t, g) => mix(980, 1013, g) + noise(8)],
    ['Fan', 'Chassis2', () => 1005 + noise(4)],
    ['Fan', 'AIO Pump', () => 1750 + noise(20)],
    ['Fan', 'Fan #5', () => 0],
    ['Control', 'CPU', () => 45],
  ]);
  const chipset = hw('/lpc/chipset/0', 'EmbeddedController', 'AMD Chipset', '/motherboard', [
    ['Temperature', 'Chipset', (_t, g) => mix(50, 56.5, g) + noise(0.3)],
  ]);

  const ram = hw('/ram', 'Memory', 'Total Memory', null, [
    ['Data', 'Memory Used', (_t, g) => mix(9.4, 17.8, g)],
    ['Data', 'Memory Available', (_t, g) => mix(21.6, 13.2, g)],
    ['Load', 'Memory', (_t, g) => mix(30, 57, g)],
  ]);
  const dimm = (n: number) => hw(`/memory/dimm/${n}`, 'Memory', `Essencore KD5AGUA80-60B280H (#${n})`, null, [
    ['Temperature', `DIMM #${n}`, (_t, g) => mix(30, 36.2 - (n - 1) * 0.6, g) + noise(0.15)],
    ['Temperature', 'Thermal Sensor High Limit', () => 55],
    ['Timing', 'tAA (CAS Latency Time)', () => 16],
    ['Data', 'Capacity', () => 16],
  ]);
  const ssd = hw('/nvme/0', 'Storage', 'TEAM TM8FPW004T', null, [
    ['Temperature', 'Composite Temperature', (_t, g) => mix(41, 48, g) + noise(0.3)],
    ['Temperature', 'Temperature #1', (_t, g) => mix(41, 48, g) + noise(0.3)],
    ['Temperature', 'Temperature #2', (_t, g) => mix(30, 40, g) + noise(0.3)],
    ['Temperature', 'Warning Temperature', () => 85],
    ['Level', 'Life', () => 99],
    ['Load', 'Used Space', () => 61.4],
    ['Throughput', 'Read Rate', (_t, g) => Math.max(0, mix(0, 4e7, g) + noise(2e7))],
  ]);
  const net = hw('/nic/{eth}', 'Network', 'Ethernet', null, [
    ['Throughput', 'Download Speed', (_t, g) => Math.max(0, mix(2e4, 6e5, g) + noise(2e5))],
    ['Throughput', 'Upload Speed', (_t, g) => Math.max(0, mix(1e4, 1.2e5, g) + noise(4e4))],
    ['Load', 'Network Utilization', () => 0.4],
  ]);
  const sys = hw('/mm/system', 'System', 'System', null, []);
  const sysSensors: MockSensor[] = [
    { id: '/mm/system/whea', name: 'WHEA hardware errors', type: 'Count', unit: '', index: 0, gen: () => 0 },
    { id: '/mm/system/ping', name: 'Ping 1.1.1.1', type: 'Latency', unit: 'ms', index: 1, gen: () => Math.max(9, 14 + noise(2) + (Math.random() < 0.03 ? 25 : 0)) },
    { id: '/mm/system/jitter', name: 'Jitter', type: 'Latency', unit: 'ms', index: 2, gen: () => 1.2 + noise(0.4) },
    { id: '/mm/system/loss', name: 'Packet loss', type: 'Level', unit: '%', index: 3, gen: () => 0 },
  ];
  sys.gens = sysSensors;
  sys.info.sensors = sysSensors.map(({ gen, ...s }) => { void gen; return s; });

  const game = hw('/mm/game', 'Game', 'Game', null, []);
  const fps = (t: number, g: number) => (g > 0.5 ? (inMenu(t) ? 238 + noise(2) : 141 + wave(t, 23) * 6 + noise(5) - (Math.random() < 0.01 ? 60 : 0)) : null);
  const gameSensors: MockSensor[] = [
    { id: '/mm/game/fps', name: 'FPS', type: 'Fps', unit: 'FPS', index: 0, gen: fps },
    { id: '/mm/game/frametime', name: 'Frametime', type: 'Latency', unit: 'ms', index: 1, gen: (t, g) => { const f = fps(t, g); return f ? 1000 / f : null; } },
    { id: '/mm/game/frametimeMax', name: 'Worst frametime', type: 'Latency', unit: 'ms', index: 2, gen: (_t, g) => (g > 0.5 ? 9 + Math.random() * 4 : null) },
    { id: '/mm/game/latency', name: 'Display latency', type: 'Latency', unit: 'ms', index: 3, gen: (_t, g) => (g > 0.5 ? 21 + noise(2) : null) },
    { id: '/mm/game/low1', name: '1% low', type: 'Fps', unit: 'FPS', index: 4, gen: (_t, g) => (g > 0.5 ? 118 + noise(1) : null) },
    { id: '/mm/game/low01', name: '0.1% low', type: 'Fps', unit: 'FPS', index: 5, gen: (_t, g) => (g > 0.5 ? 97 + noise(1) : null) },
    { id: '/mm/game/avgFps', name: 'Session average FPS', type: 'Fps', unit: 'FPS', index: 6, gen: (_t, g) => (g > 0.5 ? 141 + noise(0.3) : null) },
    { id: '/mm/game/stutters', name: 'Stutters (> 50 ms)', type: 'Count', unit: '', index: 7, gen: (_t, g) => (g > 0.5 ? 2 : null) },
  ];
  game.gens = gameSensors;
  game.info.sensors = gameSensors.map(({ gen, ...s }) => { void gen; return s; });

  return [cpu, gpu, igpu, mb, sio, chipset, ram, dimm(1), dimm(3), ssd, net, sys, game];
}

/** Streams fake service messages. Starts in a game so every part of the UI has data. */
export function startMock(onMessage: (m: ServiceMessage) => void, opts: { gaming?: boolean } = {}): () => void {
  const rig = buildRig();
  const gens = rig.flatMap((h) => h.gens);
  const start = Date.now();
  const gaming = opts.gaming ?? true;
  const game: GameStatus = { pid: 4242, name: 'Cyberpunk2077.exe', since: start - 42 * 60_000, capturing: true };

  onMessage({ type: 'hello', version: '0.1.0-demo', pawnio: true, admin: true, intervalMs: 1000 });
  onMessage({ type: 'inventory', hardware: rig.map((h) => h.info) });

  let g = gaming ? 0.95 : 0.05;
  const tick = () => {
    const t = (Date.now() - start) / 1000;
    const target = gaming ? 0.95 : 0.05;
    g += (target - g) * 0.2;
    const v: Record<string, number | null> = {};
    for (const s of gens) {
      const x = s.gen(t, g);
      v[s.id] = x == null ? null : Math.round(x * 1000) / 1000;
    }
    const f = v['/mm/game/fps'];
    if (gaming) onMessage({ type: 'focus', pid: game.pid, fg: true, cursor: inMenu(t) });
    onMessage({ type: 'tick', t: Date.now(), v, game: gaming ? game : null, fh: gaming && f ? framesFor(f, inMenu(t)) : undefined });
  };
  tick();
  const h = setInterval(tick, 1000);
  return () => clearInterval(h);
}
