import type { TempUnit } from './format.ts';

export type WidgetItem = 'fps' | 'low1' | 'cpuTemp' | 'gpuHot' | 'gpuTemp' | 'gpuPower' | 'cpuPower' | 'ping' | 'frametime' | 'latency';

/** A card built by the user: sensor ids in order, optional renamed labels. */
export interface CustomCard {
  id: string;
  title: string;
  rows: string[];
  names?: Record<string, string>;
}

export interface Settings {
  tempUnit: TempUnit;
  intervalMs: number;
  pingHost: string;
  /** sensor id -> show on Overview (overrides the default curation) */
  overrides: Record<string, boolean>;
  alerts: boolean;
  closeToTray: boolean;
  compact: boolean;
  /** Overview card order chosen by dragging, per column count ("1" | "2" | "3") -> columns of panel ids */
  cardLayouts: Record<string, string[][]>;
  customCards: CustomCard[];
  widget: { enabled: boolean; clickThrough: boolean; style: 'pill' | 'card'; items: WidgetItem[] };
  gameDetection: boolean;
  /** extra process names (lower case, e.g. "game.exe") to always treat as games */
  gameAllow: string[];
  /** process names never treated as games */
  gameDeny: string[];
}

const KEY = 'mitch-monitor.settings.v1';

const defaults: Settings = {
  tempUnit: 'C',
  intervalMs: 1000,
  pingHost: '1.1.1.1',
  overrides: {},
  alerts: true,
  closeToTray: true,
  compact: true,
  cardLayouts: {},
  customCards: [],
  widget: { enabled: false, clickThrough: false, style: 'pill', items: ['fps', 'low1', 'cpuTemp', 'gpuHot', 'gpuPower', 'ping'] },
  gameDetection: true,
  gameAllow: [],
  gameDeny: [],
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      return { ...defaults, ...s, widget: { ...defaults.widget, ...(s.widget ?? {}) } };
    }
  } catch { /* ignore corrupt settings */ }
  return structuredClone(defaults);
}

class SettingsStore {
  v = $state<Settings>(load());
  version = $state(0);

  constructor() {
    if (typeof window !== 'undefined') {
      // keep the widget window and the main window in sync
      window.addEventListener('storage', (e) => {
        if (e.key === KEY) {
          this.v = load();
          this.version++;
        }
      });
    }
  }

  save() {
    localStorage.setItem(KEY, JSON.stringify($state.snapshot(this.v)));
    this.version++;
  }

  update(fn: (s: Settings) => void) {
    fn(this.v);
    this.save();
  }
}

export const settings = new SettingsStore();
