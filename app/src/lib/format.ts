import type { SensorInfo } from './types.ts';

export type TempUnit = 'C' | 'F';

const nf = (digits: number) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const f0 = nf(0), f1 = nf(1), f2 = nf(2), f3 = nf(3);

export function digitsFor(type: string): number {
  switch (type) {
    case 'Voltage': return 3;
    case 'Current': case 'Timing': case 'Factor': return 2;
    case 'Temperature': case 'Power': case 'Load': case 'Level': case 'Control': case 'Data': case 'Latency': case 'Energy': case 'Noise': case 'Humidity': case 'Flow':
      return 1;
    default: return 0;
  }
}

function fmt(v: number, digits: number): string {
  return (digits === 0 ? f0 : digits === 1 ? f1 : digits === 2 ? f2 : f3).format(v);
}

export function convert(s: Pick<SensorInfo, 'type'>, v: number, temp: TempUnit): number {
  return s.type === 'Temperature' && temp === 'F' ? v * 9 / 5 + 32 : v;
}

/** Number only (used in min/max/avg columns). */
export function num(s: Pick<SensorInfo, 'type' | 'unit'>, v: number | null | undefined, temp: TempUnit = 'C'): string {
  if (v == null || !Number.isFinite(v)) return '–';
  if (s.type === 'Throughput') return throughput(v).replace(/ (\w)?B\/s$/, (_m, k) => (k ? k : 'B'));
  return fmt(convert(s, v, temp), digitsFor(s.type));
}

export function unitLabel(s: Pick<SensorInfo, 'type' | 'unit'>, temp: TempUnit = 'C', v?: number | null): string {
  if (s.type === 'Temperature') return temp === 'F' ? '°F' : '°C';
  if (s.type === 'Fan') return 'rpm';
  if (s.type === 'Throughput') return v == null ? 'B/s' : throughput(v).split(' ')[1];
  if (s.type === 'Fps') return 'fps';
  return s.unit;
}

/** Number with unit (used in the Now column and tiles). */
export function withUnit(s: Pick<SensorInfo, 'type' | 'unit'>, v: number | null | undefined, temp: TempUnit = 'C'): string {
  if (v == null || !Number.isFinite(v)) return '–';
  if (s.type === 'Throughput') return throughput(v);
  const u = unitLabel(s, temp, v);
  return u ? `${num(s, v, temp)} ${u}` : num(s, v, temp);
}

export function throughput(bps: number): string {
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let i = 0;
  while (bps >= 1024 && i < units.length - 1) { bps /= 1024; i++; }
  return `${fmt(bps, i === 0 ? 0 : 1)} ${units[i]}`;
}

export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export function longDuration(ms: number): string {
  const m = Math.round(ms / 60000);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h} h ${m % 60} m` : `${m} m`;
}
