import { buildLayout, defaultVisible, isBogus, type Layout } from './curate.ts';
import { uniqueIds } from './inventory.ts';
import type { FrameHist } from './gameplay.ts';
import type { GameStatus, HardwareInfo, SensorInfo, ServiceMessage, Stat } from './types.ts';
import { settings } from './settings.svelte.ts';

const HISTORY = 180;

export interface Hello {
  version: string;
  pawnio: boolean;
  admin: boolean;
}

class History {
  buf = new Float64Array(HISTORY).fill(NaN);
  i = 0;
  push(v: number | null) {
    this.buf[this.i] = v ?? NaN;
    this.i = (this.i + 1) % HISTORY;
  }
  series(n = HISTORY): number[] {
    const out: number[] = [];
    for (let k = HISTORY - n; k < HISTORY; k++) out.push(this.buf[(this.i + k) % HISTORY]);
    return out;
  }
}

/** All live sensor state. One instance per window. */
class MonitorStore {
  connected = $state(false);
  demo = $state(false);
  error = $state<string | null>(null);
  hello = $state.raw<Hello | null>(null);
  inventory = $state.raw<HardwareInfo[]>([]);
  layout = $state.raw<Layout | null>(null);
  values = $state.raw<Record<string, number | null>>({});
  stats = $state.raw<Record<string, Stat>>({});
  game = $state.raw<GameStatus | null>(null);
  /** this tick's frame histogram while a game is captured */
  frames: FrameHist | null = null;
  /** latest focus report for the watched game */
  focus: { pid: number; fg: boolean; cursor: boolean | null; at: number } | null = null;
  /** values computed in the app that replace the service's (gameplay-only session FPS and lows) */
  overrides: Record<string, number | null> = {};
  t = $state(0);
  ticks = $state(0);
  sessionStart = $state(Date.now());

  sensors = new Map<string, { s: SensorInfo; hw: HardwareInfo }>();
  history = new Map<string, History>();
  private statsMut: Record<string, Stat> = {};
  private tickListeners = new Set<() => void>();

  onTick(fn: () => void): () => void {
    this.tickListeners.add(fn);
    return () => this.tickListeners.delete(fn);
  }

  handle(msg: ServiceMessage) {
    switch (msg.type) {
      case 'hello':
        this.hello = { version: msg.version, pawnio: msg.pawnio, admin: msg.admin };
        break;
      case 'inventory':
        this.setInventory(msg.hardware);
        break;
      case 'tick':
        this.frames = msg.fh ?? null;
        this.applyTick(msg.t, msg.v, msg.game);
        break;
      case 'focus':
        this.focus = { pid: msg.pid, fg: msg.fg, cursor: msg.cursor, at: Date.now() };
        break;
    }
  }

  setInventory(hw: HardwareInfo[]) {
    this.inventory = uniqueIds(hw);
    this.relayout();
  }

  /** Rebuild the Overview layout (after an inventory change or a visibility override). */
  relayout() {
    const overrides = settings.v.overrides;
    const layout = buildLayout(this.inventory, (h, s) => overrides[s.id] ?? defaultVisible(h, s));
    this.sensors.clear();
    for (const h of this.inventory) for (const s of h.sensors) this.sensors.set(s.id, { s, hw: h });
    for (const d of layout.derived) {
      const hw = this.inventory.find((h) => h.id === d.hwId)!;
      this.sensors.set(d.info.id, { s: d.info, hw });
    }
    this.layout = layout;
  }

  private applyTick(t: number, raw: Record<string, number | null>, game: GameStatus | null) {
    const v: Record<string, number | null> = { ...raw };
    for (const d of this.layout?.derived ?? []) {
      const xs = d.inputs.map((id) => raw[id]).filter((x): x is number => x != null && Number.isFinite(x));
      v[d.info.id] = xs.length ? (d.op === 'max' ? Math.max(...xs) : xs.reduce((a, b) => a + b, 0) / xs.length) : null;
    }
    for (const id in this.overrides) if (id in v) v[id] = this.overrides[id];
    for (const id in v) {
      const x = v[id];
      let h = this.history.get(id);
      if (!h) this.history.set(id, (h = new History()));
      const meta = this.sensors.get(id);
      const ok = x != null && Number.isFinite(x) && !(meta && isBogus(meta.s, x));
      h.push(ok ? x : null);
      if (!ok) continue;
      // new object per tick so Svelte sees the change
      const st = this.statsMut[id];
      this.statsMut[id] = st
        ? { min: Math.min(st.min, x!), max: Math.max(st.max, x!), sum: st.sum + x!, n: st.n + 1 }
        : { min: x!, max: x!, sum: x!, n: 1 };
    }
    this.values = v;
    this.stats = { ...this.statsMut };
    this.game = game;
    this.t = t;
    this.ticks++;
    for (const fn of this.tickListeners) fn();
  }

  resetStats() {
    this.statsMut = {};
    this.stats = {};
    this.sessionStart = Date.now();
  }

  series(id: string | undefined, n?: number): number[] {
    if (!id) return [];
    return this.history.get(id)?.series(n) ?? [];
  }

  value(id: string | undefined): number | null {
    if (!id) return null;
    const x = this.values[id];
    return x == null || !Number.isFinite(x) ? null : x;
  }

  info(id: string | undefined) {
    return id ? this.sensors.get(id) : undefined;
  }
}

export const monitor = new MonitorStore();

