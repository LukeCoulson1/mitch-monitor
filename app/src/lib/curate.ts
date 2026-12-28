// Turns whatever hardware the service reports into the Overview layout.
// Everything is rule-based on LibreHardwareMonitor's names, so a hardware swap keeps working.

import type { HardwareInfo, SensorInfo } from './types.ts';

export type Tone = 'temp' | 'volt' | 'power' | 'fan' | 'health' | 'load' | 'clock' | 'data';

export interface Row {
  id: string;
  label: string;
  sensor: SensorInfo;
}

export interface Group {
  name: string;
  tone: Tone;
  rows: Row[];
}

export interface CoreTile {
  label: string;
  clock?: string;
  temp?: string;
}

export interface Ring {
  temp?: string;
  load?: string;
  limit: number;
  stats: { label: string; id?: string }[];
}

export interface Panel {
  id: string;
  title: string;
  sub?: string;
  ring?: Ring;
  cores?: CoreTile[];
  groups: Group[];
}

export interface Derived {
  info: SensorInfo;
  hwId: string;
  inputs: string[];
  op: 'max' | 'avg';
}

/** Well-known sensors other features (live strip, widget, recaps, alerts) read directly. */
export interface KeySensors {
  cpuName?: string;
  gpuName?: string;
  cpuTemp?: string;
  cpuLoad?: string;
  cpuPower?: string;
  cpuClock?: string;
  cpuVcore?: string;
  gpuTemp?: string;
  gpuHot?: string;
  gpuMem?: string;
  gpuPower?: string;
  gpuClock?: string;
  gpuLoad?: string;
  ping?: string;
  jitter?: string;
  loss?: string;
  whea?: string;
  fps?: string;
  frametime?: string;
  frametimeMax?: string;
  latency?: string;
  low1?: string;
  low01?: string;
  avgFps?: string;
  stutters?: string;
}

export interface Layout {
  panels: Record<string, Panel>;
  columns: string[][];
  derived: Derived[];
  key: KeySensors;
  /** sensor id -> label used on the Overview (for the Sensors page and alerts) */
  labels: Record<string, string>;
}

export interface Limits {
  warn: number;
  crit: number;
}

const isGpu = (h: HardwareInfo) => h.kind.startsWith('Gpu');

export function isIntegratedGpu(h: HardwareInfo): boolean {
  if (!isGpu(h)) return false;
  return /^AMD Radeon\(TM\)( \d+M?)? Graphics$|Radeon Graphics$|UHD Graphics|Iris|Intel\(R\) Graphics|Arc\(TM\) Graphics/i.test(h.name);
}

/** Names motherboard sensor chips (via LHM) give the CPU core voltage. Not "Vcore SoC", "Vcore Misc" etc. */
const BOARD_VCORE = /^(V ?core|CPU Core|CPU VCORE|VCORE Voltage)$/i;

/** The CPU core voltage read by the motherboard's sensor chip, if the board exposes one. */
function boardVcore(inv: HardwareInfo[]): { hw: HardwareInfo; sensor: SensorInfo } | undefined {
  const boards = new Set(inv.filter((h) => h.kind === 'Motherboard').map((h) => h.id));
  for (const hw of inv) {
    if (!(boards.has(hw.id) || (hw.parent && boards.has(hw.parent)))) continue;
    const sensor = hw.sensors.find((s) => s.type === 'Voltage' && BOARD_VCORE.test(s.name));
    if (sensor) return { hw, sensor };
  }
  return undefined;
}

const find = (h: HardwareInfo | undefined, type: string, re: RegExp) =>
  h?.sensors.find((s) => s.type === type && re.test(s.name));

const findAll = (h: HardwareInfo | undefined, type: string, re: RegExp) =>
  h ? h.sensors.filter((s) => s.type === type && re.test(s.name)) : [];

/** Default Overview visibility. The user can override any sensor on the Sensors page. */
export function defaultVisible(h: HardwareInfo, s: SensorInfo): boolean {
  const n = s.name;
  if (h.kind === 'Network') return /Download Speed|Upload Speed/.test(n);
  if (h.kind === 'Game') return false;
  if (['Timing', 'Factor', 'Control', 'Throughput', 'Energy', 'Frequency'].includes(s.type)) return false;
  if (/Distance to TjMax|Thermal Sensor|Sensor Resolution|Warning Temperature|Critical Temperature/.test(n)) return false;
  if (h.kind === 'Memory') {
    if (h.id === '/vram') return false;
    if (s.type === 'Data') return /Memory Used/.test(n);
    if (s.type === 'Load') return /^Memory$/.test(n);
    // DDR5 PMIC (LHM 0.9.7): rails VDD/VDDQ/VPP on the Overview; input and LDO outputs on the Sensors page
    if (s.type === 'Voltage' && /^(VIN|1\.8V VOut|1\.0V VOut)/.test(n)) return false;
    return s.type === 'Temperature' || s.type === 'Voltage';
  }
  if (h.kind === 'Cpu') {
    if (s.type === 'Load') return /^CPU Total$/.test(n);
    if (s.type === 'Clock') return /^Cores \(Average( Effective)?\)$|^(Fabric|Uncore|Memory)$/.test(n);
    if (s.type === 'Temperature') return !/^(P-|E-)?Core #\d+$/.test(n) && !/^Core \(Tctl\)$/.test(n) || false;
    if (s.type === 'Voltage') return !/#\d+/.test(n) && !/^GFX$/.test(n);
    if (s.type === 'Power') return !/#\d+/.test(n);
    return s.type === 'Current';
  }
  if (isGpu(h)) {
    if (s.type === 'Load') return /^GPU Core$/.test(n);
    if (s.type === 'SmallData') return /^GPU Memory Used$|D3D Dedicated Memory Used/.test(n) && !/D3D/.test(n);
    if (s.type === 'Data') return false;
    // RTX 50 (LHM 0.9.7): the hottest zone is "GPU Hot Spot"; the 6 zones and 16 memory chips stay on the Sensors page
    if (s.type === 'Temperature' && /^GPU (Hot Spot|Memory) #\d+$/.test(n)) return false;
    return ['Temperature', 'Clock', 'Power', 'Fan', 'Voltage'].includes(s.type);
  }
  if (h.kind === 'Storage') {
    if (s.type === 'Temperature') return true;
    if (s.type === 'Level') return /^Life$/.test(n);
    return false;
  }
  if (h.kind === 'System') return true;
  return ['Temperature', 'Voltage', 'Fan', 'Power', 'Current', 'Flow', 'Load', 'Level'].includes(s.type);
}

/** Friendlier names for the Overview. */
export function prettyLabel(h: HardwareInfo, s: SensorInfo): string {
  const n = s.name;
  if (h.kind === 'Cpu') {
    if (s.type === 'Voltage') {
      if (/^Core \(SVI\d TFN\)$/.test(n)) return 'VDDCR_VDD';
      if (/^SoC \(SVI\d TFN\)$/.test(n)) return 'VDDCR_SOC';
      if (n === 'CPU Core') return 'Vcore';
      if (n === 'VDDCR') return 'VDDCR_VDD';
      if (n === 'VDDCR SoC') return 'VDDCR_SOC';
    }
    if (s.type === 'Clock') {
      if (n === 'Fabric') return 'FCLK';
      if (n === 'Uncore') return 'UCLK';
      if (n === 'Memory') return 'MCLK';
      if (/^Cores \(Average Effective\)$/.test(n)) return 'Effective clock (avg)';
      if (/^Cores \(Average\)$/.test(n)) return 'Core clocks (avg)';
    }
    if (s.type === 'Temperature') {
      if (n === 'CCDs Average (Tdie)') return 'Die (average)';
      if (n === 'CCDs Max (Tdie)') return 'Die (max)';
      if (n === 'Core Max') return 'Hottest core';
      if (n === 'SoC') return 'SoC';
    }
    if (s.type === 'Power') {
      if (n === 'Package' || n === 'CPU Package') return 'Package power';
      if (n === 'CPU Cores') return 'Cores power';
      if (n === 'SoC') return 'SoC power';
    }
    if (s.type === 'Load' && n === 'CPU Total') return 'Total usage';
  }
  if (isGpu(h)) {
    if (s.type === 'Temperature') {
      if (n === 'GPU Core') return 'GPU temperature';
      if (n === 'GPU Hot Spot') return 'Hot spot';
      if (n === 'GPU Memory Junction' || n === 'GPU Memory') return 'Memory junction';
    }
    if (s.type === 'Clock') {
      if (n === 'GPU Core') return 'GPU clock';
      if (n === 'GPU Memory') return 'Memory clock';
    }
    if (s.type === 'Power') {
      if (n === 'GPU PPT') return 'TGP (PPT)';
      if (n === 'GPU Package') return h.kind === 'GpuNvidia' ? 'Board power' : 'Package power';
    }
    if (s.type === 'Load' && n === 'GPU Core') return 'GPU load';
    if (s.type === 'SmallData' && n === 'GPU Memory Used') return 'VRAM used';
    if (s.type === 'Voltage' && /Core/.test(n)) return 'Core voltage';
    if (s.type === 'Fan') return n.replace(/^GPU /, '');
    return n.replace(/^GPU /, '');
  }
  if (h.kind === 'Storage' && s.type === 'Temperature') {
    if (/^(Composite )?Temperature$/.test(n)) return 'Drive temperature';
    const m = n.match(/^Temperature #(\d+)$/);
    if (m) return `Drive temperature ${Number(m[1]) + 1}`;
  }
  if (h.kind === 'Storage' && n === 'Life') return 'Life remaining';
  if (h.kind === 'Memory') {
    if (s.type === 'Temperature' && /^DIMM #\d+$/.test(n)) return 'SPD hub temperature';
    if (s.type === 'Data' && n === 'Memory Used') return 'Memory used';
    if (s.type === 'Voltage' && /^VDD \(SWA\)/.test(n)) return 'VDD (PMIC)';
    if (s.type === 'Voltage' && /^VDDQ \(SWB\)/.test(n)) return 'VDDQ (PMIC)';
    if (s.type === 'Voltage' && /^VPP \(SWC\)/.test(n)) return 'VPP (PMIC)';
    if (s.type === 'Load' && n === 'Memory') return 'Memory load';
  }
  if (h.kind === 'Network') {
    if (n === 'Download Speed') return `${h.name} ↓`;
    if (n === 'Upload Speed') return `${h.name} ↑`;
  }
  return n;
}

export function limitsFor(h: HardwareInfo | undefined, s: SensorInfo): Limits | null {
  const n = s.name;
  if (s.type === 'Count' && /WHEA/.test(n)) return { warn: 1, crit: 1 };
  if (s.type === 'Level' && /Packet loss/.test(n)) return { warn: 2, crit: 10 };
  if (s.type === 'Latency' && /^Ping/.test(n)) return { warn: 80, crit: 150 };
  if (s.type !== 'Temperature' || !h) return null;
  if (/Limit|Resolution|Warning|Critical|Distance/.test(n)) return null;
  if (h.kind === 'Cpu') return /intel/i.test(h.name) ? { warn: 90, crit: 100 } : { warn: 85, crit: 95 };
  if (isGpu(h)) {
    if (/Hot Spot/.test(n)) return { warn: 95, crit: 105 };
    if (/Memory/.test(n)) return { warn: 95, crit: 105 };
    return h.kind === 'GpuNvidia' ? { warn: 83, crit: 88 } : { warn: 85, crit: 95 };
  }
  if (h.kind === 'Storage') return { warn: 70, crit: 80 };
  if (h.kind === 'Memory') return { warn: 70, crit: 85 };
  if (/VRM|MOS/i.test(n)) return { warn: 100, crit: 115 };
  if (/PCH|Chipset/i.test(n)) return { warn: 80, crit: 90 };
  if (/CPU/i.test(n)) return { warn: 90, crit: 100 };
  return { warn: 80, crit: 95 };
}

/** True for readings that are clearly "no sensor connected" (e.g. -40 °C or 255 °C on unused SuperIO inputs). */
export function isBogus(s: SensorInfo, v: number): boolean {
  if (s.type === 'Temperature') return v <= -30 || v >= 150;
  return false;
}

function groupBy(rows: Row[], h: HardwareInfo): Group[] {
  const order: [Tone, string, string[]][] = [
    ['temp', 'Temperatures', ['Temperature']],
    ['volt', 'Voltages', ['Voltage', 'Current']],
    ['clock', 'Clocks', ['Clock']],
    ['power', 'Power', ['Power']],
    ['fan', 'Fans & pumps', ['Fan', 'Flow']],
    ['load', 'Usage', ['Load', 'Level', 'Data', 'SmallData', 'Throughput']],
  ];
  const groups: Group[] = [];
  for (const [tone, name, types] of order) {
    const rs = rows.filter((r) => types.includes(r.sensor.type));
    if (rs.length) groups.push({ name, tone, rows: rs });
  }
  void h;
  return groups;
}

const rowOf = (h: HardwareInfo, s: SensorInfo): Row => ({ id: s.id, label: prettyLabel(h, s), sensor: s });

function sortByPriority(rows: Row[], prio: RegExp[]): Row[] {
  const rank = (r: Row) => {
    const i = prio.findIndex((re) => re.test(r.sensor.name));
    return i < 0 ? prio.length : i;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.sensor.index - b.sensor.index);
}

export function buildLayout(inv: HardwareInfo[], visible: (h: HardwareInfo, s: SensorInfo) => boolean): Layout {
  const panels: Record<string, Panel> = {};
  const derived: Derived[] = [];
  const key: KeySensors = {};
  const labels: Record<string, string> = {};
  const col1: string[] = [], col2: string[] = [], col3: string[] = [];

  const byParent = (id: string) => inv.filter((h) => h.parent === id);
  const vis = (h: HardwareInfo) => h.sensors.filter((s) => visible(h, s));

  for (const h of inv) for (const s of h.sensors) labels[s.id] = prettyLabel(h, s);

  // ---------- CPU ----------
  for (const cpu of inv.filter((h) => h.kind === 'Cpu')) {
    const intel = /intel/i.test(cpu.name);
    const temp = find(cpu, 'Temperature', /^Core \(Tctl\/Tdie\)$/) ?? find(cpu, 'Temperature', /^Core \(Tctl\)$/)
      ?? find(cpu, 'Temperature', /^CPU Package$/) ?? find(cpu, 'Temperature', /^Core Max$/);
    const load = find(cpu, 'Load', /^CPU Total$/);
    const power = find(cpu, 'Power', /^(CPU )?Package$/);

    // core tiles
    let clocks = findAll(cpu, 'Clock', /^Core #\d+ \(Effective\)$/);
    if (!clocks.length) clocks = findAll(cpu, 'Clock', /^(P-|E-)?Core #\d+$/);
    const tiles: CoreTile[] = clocks.map((c) => {
      const base = c.name.replace(/ \(Effective\)$/, '');
      const t = find(cpu, 'Temperature', new RegExp(`^${base.replace(/[#()]/g, '\\$&')}$`));
      const m = base.match(/^(P-|E-)?Core #(\d+)$/);
      const label = m ? (m[1] ? `${m[1][0]}${m[2]}` : `Core ${Number(m[2]) - 1}`) : base;
      return { label, clock: c.id, temp: t?.id };
    });

    let avgClock = find(cpu, 'Clock', /^Cores \(Average Effective\)$/) ?? find(cpu, 'Clock', /^Cores \(Average\)$/);
    if (!avgClock && clocks.length) {
      avgClock = { id: `${cpu.id}/derived/avgclock`, name: 'Core clocks (avg)', type: 'Clock', unit: 'MHz', index: 9000 };
      derived.push({ info: avgClock, hwId: cpu.id, inputs: clocks.map((c) => c.id), op: 'avg' });
      labels[avgClock.id] = avgClock.name;
    }

    const coreTemps = findAll(cpu, 'Temperature', /^(P-|E-)?Core #\d+$/);
    let hottest: SensorInfo | undefined = find(cpu, 'Temperature', /^Core Max$/);
    if (!hottest && coreTemps.length) {
      hottest = { id: `${cpu.id}/derived/hottest`, name: 'Hottest core', type: 'Temperature', unit: '°C', index: 9001 };
      derived.push({ info: hottest, hwId: cpu.id, inputs: coreTemps.map((c) => c.id), op: 'max' });
      labels[hottest.id] = hottest.name;
    }
    const vids = findAll(cpu, 'Voltage', /^Core #\d+ VID$|^(P-|E-)Core #\d+$/);
    let maxVid: SensorInfo | undefined;
    if (vids.length) {
      maxVid = { id: `${cpu.id}/derived/maxvid`, name: 'Core VID (max)', type: 'Voltage', unit: 'V', index: 9002 };
      derived.push({ info: maxVid, hwId: cpu.id, inputs: vids.map((c) => c.id), op: 'max' });
      labels[maxVid.id] = maxVid.name;
    }

    const extra = [avgClock, hottest, maxVid].filter((x): x is SensorInfo => !!x && x.id.includes('/derived/'));
    const rows = [...vis(cpu), ...extra.filter((x) => visible(cpu, x))].map((s) => rowOf(cpu, s));

    // Vcore. LHM reads it from the CPU on Zen 1-3 and Intel. On Ryzen 7000/9000 it doesn't (the SVI readout
    // is disabled), so borrow the motherboard sensor chip's Vcore and show it in the CPU card too.
    let vcore = find(cpu, 'Voltage', /^Core \(SVI\d TFN\)$/) ?? find(cpu, 'Voltage', /^CPU Core$/) ?? find(cpu, 'Voltage', /^VDDCR$/);
    if (!vcore) {
      const board = boardVcore(inv);
      if (board) {
        vcore = board.sensor;
        if (visible(board.hw, board.sensor)) rows.unshift({ id: vcore.id, label: 'Vcore', sensor: vcore });
      }
    }
    const tempRows = sortByPriority(rows.filter((r) => r.sensor.type === 'Temperature'),
      [/Tctl\/Tdie/, /^Core \(Tdie\)/, /CCDs Average/, /CCDs Max/, /^CCD\d/, /^CPU Package/, /^Core Max|Hottest/, /^Core Average/, /^SoC/]);
    const voltRows = sortByPriority(rows.filter((r) => r.sensor.type === 'Voltage' || r.sensor.type === 'Current'),
      [/^Core \(SVI/, /^SoC \(SVI/, /^CPU Core$/, /^VDDCR$/, /^VDDCR SoC$/, BOARD_VCORE, /VID/, /TDC/, /EDC/]);
    const cpRows = sortByPriority(rows.filter((r) => ['Power', 'Clock', 'Load'].includes(r.sensor.type)),
      [/Package/, /Cores$/, /^SoC$/, /Cores \(Average/, /Core clocks/, /^Fabric$/, /^Uncore$/, /^Memory$/, /CPU Total/]);

    const p: Panel = {
      id: cpu.id,
      title: cpu.name.replace(/^AMD |^Intel |\(R\)|\(TM\)/g, '').replace(/\s+/g, ' ').trim(),
      ring: {
        temp: temp?.id,
        load: load?.id,
        limit: intel ? 100 : 95,
        stats: [
          { label: 'Core clocks', id: avgClock?.id },
          { label: 'Package', id: power?.id },
          { label: 'Usage', id: load?.id },
        ],
      },
      cores: tiles,
      groups: [
        { name: 'Temperatures', tone: 'temp' as Tone, rows: tempRows },
        { name: 'Voltages', tone: 'volt' as Tone, rows: voltRows },
        { name: 'Clocks & power', tone: 'power' as Tone, rows: cpRows },
      ].filter((g) => g.rows.length),
    };
    panels[p.id] = p;
    col1.push(p.id);
    if (!key.cpuTemp) {
      Object.assign(key, {
        cpuName: p.title, cpuTemp: temp?.id, cpuLoad: load?.id, cpuPower: power?.id, cpuClock: avgClock?.id,
        cpuVcore: vcore?.id,
      });
    }
  }

  // ---------- System (health + network) ----------
  const sys = inv.find((h) => h.kind === 'System');
  if (sys) {
    const rows = vis(sys).map((s) => rowOf(sys, s));
    const netRows: Row[] = [];
    for (const n of inv.filter((h) => h.kind === 'Network')) {
      if (/Local Area Connection\*|-.*(Filter|Scheduler|Driver)|Loopback|isatap|Teredo|Bluetooth/i.test(n.name)) continue;
      netRows.push(...vis(n).map((s) => rowOf(n, s)));
    }
    panels[sys.id] = {
      id: sys.id,
      title: 'System',
      sub: 'Windows · network',
      groups: [
        { name: 'Health & latency', tone: 'health', rows },
        ...(netRows.length ? [{ name: 'Network', tone: 'load' as Tone, rows: netRows }] : []),
      ],
    };
    col1.push(sys.id);
    key.whea = find(sys, 'Count', /WHEA/)?.id;
    key.ping = find(sys, 'Latency', /^Ping/)?.id;
    key.jitter = find(sys, 'Latency', /^Jitter/)?.id;
    key.loss = find(sys, 'Level', /loss/i)?.id;
  }

  // ---------- GPU(s) ----------
  const gpus = inv.filter(isGpu).sort((a, b) => Number(isIntegratedGpu(a)) - Number(isIntegratedGpu(b)));
  for (const gpu of gpus) {
    const integrated = isIntegratedGpu(gpu);
    if (integrated && gpus.length > 1) continue;
    const hot = find(gpu, 'Temperature', /^GPU Hot Spot$/);
    const core = find(gpu, 'Temperature', /^GPU Core$/);
    const mem = find(gpu, 'Temperature', /^GPU Memory( Junction)?$/);
    const load = find(gpu, 'Load', /^GPU Core$/);
    const power = find(gpu, 'Power', /^GPU Package$/) ?? find(gpu, 'Power', /^GPU PPT$/) ?? find(gpu, 'Power', /.*/);
    const clock = find(gpu, 'Clock', /^GPU Core$/);
    const rows = vis(gpu).map((s) => rowOf(gpu, s));
    const tempRows = sortByPriority(rows.filter((r) => r.sensor.type === 'Temperature'), [/^GPU Core$/, /Memory/, /^GPU Hot Spot$/]);
    const other = sortByPriority(rows.filter((r) => r.sensor.type !== 'Temperature'),
      [/^GPU PPT$/, /^GPU Package$/, /Power/, /^GPU Core$/, /^GPU Memory$/, /Clock/, /Fan/, /Voltage/, /Memory Used/]);
    const p: Panel = {
      id: gpu.id,
      title: gpu.name.replace(/^NVIDIA |^AMD |\(TM\)|\(R\)/g, '').replace(/\s+/g, ' ').trim(),
      ring: {
        temp: (hot ?? core)?.id,
        load: load?.id,
        limit: hot ? 110 : 90,
        stats: [
          { label: 'GPU clock', id: clock?.id },
          { label: 'Power', id: power?.id },
          { label: 'Load', id: load?.id },
        ],
      },
      groups: [
        { name: 'Temperatures', tone: 'temp' as Tone, rows: tempRows },
        { name: 'Power, clocks & fans', tone: 'power' as Tone, rows: other },
      ].filter((g) => g.rows.length),
    };
    panels[p.id] = p;
    col2.push(p.id);
    if (!key.gpuTemp) {
      Object.assign(key, {
        gpuName: p.title, gpuTemp: core?.id, gpuHot: hot?.id, gpuMem: mem?.id, gpuPower: power?.id,
        gpuClock: clock?.id, gpuLoad: load?.id,
      });
    }
  }

  // ---------- Memory ----------
  const ram = inv.find((h) => h.kind === 'Memory' && h.id === '/ram');
  const dimms = inv.filter((h) => h.kind === 'Memory' && h.id !== '/ram' && h.id !== '/vram');
  if (ram || dimms.length) {
    const groups: Group[] = [];
    if (ram) groups.push({ name: 'System memory', tone: 'load', rows: vis(ram).map((s) => rowOf(ram, s)) });
    for (const d of dimms) {
      // LHM 0.9.6 names DIMMs "G Skill Intl - F5-... (#1)"; 0.9.7 only the part number, slot in the id
      const m = d.name.match(/^(.*?)\s*\(#(\d+)\)$/);
      const slot = m?.[2] ?? d.id.match(/\/dimm\/(\d+)$/)?.[1];
      const part = (m ? m[1] : d.name).replace(/ Intl| Technology| Inc\.?/g, '');
      const name = slot ? `DIMM #${slot} · ${part}` : part;
      const rows = vis(d).map((s) => rowOf(d, s));
      if (rows.length) groups.push({ name, tone: 'volt', rows });
    }
    const cap = dimms.map((d) => d.sensors.find((s) => s.name === 'Capacity')).filter(Boolean).length;
    panels['memory'] = { id: 'memory', title: 'Memory', sub: cap ? `${cap} DIMM${cap > 1 ? 's' : ''}` : undefined, groups: groups.filter((g) => g.rows.length) };
    col2.push('memory');
  }

  // ---------- Motherboard ----------
  for (const mb of inv.filter((h) => h.kind === 'Motherboard')) {
    const subs = byParent(mb.id);
    const rows = [mb, ...subs].flatMap((h) => vis(h).map((s) => rowOf(h, s)));
    panels[mb.id] = {
      id: mb.id,
      title: 'Motherboard',
      sub: [mb.name, ...subs.map((s) => s.name)].join(' · '),
      groups: groupBy(rows, mb),
    };
    col3.push(mb.id);
  }

  // ---------- Storage ----------
  const drives = inv.filter((h) => h.kind === 'Storage');
  if (drives.length) {
    panels['storage'] = {
      id: 'storage',
      title: 'Storage',
      sub: `${drives.length} drive${drives.length > 1 ? 's' : ''}`,
      groups: drives.map((d) => ({ name: d.name, tone: 'temp' as Tone, rows: vis(d).map((s) => rowOf(d, s)) })).filter((g) => g.rows.length),
    };
    col3.push('storage');
  }

  // ---------- Everything else (coolers, PSUs, controllers, batteries) ----------
  const handled = new Set(['Cpu', 'System', 'Network', 'Memory', 'Motherboard', 'Storage', 'Game']);
  for (const h of inv) {
    if (handled.has(h.kind) || isGpu(h) || (h.parent && inv.some((p) => p.id === h.parent && p.kind === 'Motherboard'))) continue;
    const rows = vis(h).map((s) => rowOf(h, s));
    if (!rows.length) continue;
    panels[h.id] = { id: h.id, title: h.name, sub: h.kind, groups: groupBy(rows, h) };
    col3.push(h.id);
  }

  // ---------- Game (PresentMon) ----------
  const game = inv.find((h) => h.kind === 'Game');
  if (game) {
    const g = (suffix: string) => game.sensors.find((s) => s.id.endsWith('/' + suffix))?.id;
    Object.assign(key, {
      fps: g('fps'), frametime: g('frametime'), frametimeMax: g('frametimeMax'), latency: g('latency'),
      low1: g('low1'), low01: g('low01'), avgFps: g('avgFps'), stutters: g('stutters'),
    });
  }

  return { panels, columns: [col1, col2, col3], derived, key, labels };
}
