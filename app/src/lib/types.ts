// Mirrors the NDJSON protocol written by sensor-service/Protocol.cs.

import type { FrameHist } from './gameplay.ts';

export interface SensorInfo {
  id: string;
  name: string;
  /** LibreHardwareMonitor SensorType name, plus our own: Fps, Latency, Count. */
  type: string;
  unit: string;
  index: number;
}

export interface HardwareInfo {
  id: string;
  parent: string | null;
  /** HardwareType name: Cpu, GpuNvidia, GpuAmd, GpuIntel, Memory, Motherboard, SuperIO, Storage, Network, Cooler, Psu, EmbeddedController, System, Game ... */
  kind: string;
  name: string;
  sensors: SensorInfo[];
}

export interface GameStatus {
  pid: number;
  name: string;
  since: number;
  capturing: boolean;
  error?: string;
}

export type ServiceMessage =
  | { type: 'hello'; version: string; pawnio: boolean; admin: boolean; intervalMs: number }
  | { type: 'inventory'; hardware: HardwareInfo[] }
  | { type: 'tick'; t: number; v: Record<string, number | null>; game: GameStatus | null; fh?: FrameHist }
  /** from the app shell (not the service): is the watched game in front, is the cursor showing */
  | { type: 'focus'; pid: number; fg: boolean; cursor: boolean | null };

export interface Stat {
  min: number;
  max: number;
  sum: number;
  n: number;
}
