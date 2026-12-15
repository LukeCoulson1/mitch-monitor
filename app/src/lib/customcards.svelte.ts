// Your own Overview cards: any sensors, in any order, built by dragging sensors in.

import { settings, type CustomCard } from './settings.svelte.ts';
import { monitor } from './store.svelte.ts';
import { prettyLabel, type Panel } from './curate.ts';
import { placeRow } from './cardlayout.ts';
import type { HardwareInfo, SensorInfo } from './types.ts';

const PREFIX: Record<string, string> = { Cpu: 'CPU', GpuAmd: 'GPU', GpuNvidia: 'GPU', GpuIntel: 'GPU', Memory: 'RAM', Motherboard: 'Board', SuperIO: 'Board' };

/** A label that still makes sense out of its hardware's card, e.g. "Hot spot" -> "GPU hot spot". */
export function cardLabel(h: HardwareInfo | undefined, s: SensorInfo): string {
  if (!h) return s.name;
  const base = prettyLabel(h, s);
  const pre = PREFIX[h.kind] ?? (h.kind === 'Storage' ? h.name.split(/\s+/).slice(0, 2).join(' ') : '');
  if (!pre || base.toLowerCase().startsWith(pre.toLowerCase())) return base;
  const keepCase = /^[A-Z0-9]{2}/.test(base) || /^[A-Z][a-z]+ #/.test(base);
  return `${pre} ${keepCase ? base : base[0].toLowerCase() + base.slice(1)}`;
}

export type DropTarget = { card: string; idx: number } | 'new' | 'remove' | null;

interface RowDrag {
  sensor: string;
  /** custom card the row is being moved out of (null = copied from a built-in card or the picker) */
  from: string | null;
  label: string;
  x: number;
  y: number;
  over: DropTarget;
}

class Cards {
  /** the card the sensor picker adds to; while set, rows on every card can be dragged */
  editing = $state<string | null>(null);
  drag = $state<RowDrag | null>(null);

  get list(): CustomCard[] {
    return settings.v.customCards ?? [];
  }

  byId(id: string): CustomCard | undefined {
    return this.list.find((c) => c.id === id);
  }

  label(card: CustomCard, sensor: string): string {
    const n = card.names?.[sensor];
    if (n) return n;
    const info = monitor.info(sensor);
    return info ? cardLabel(info.hw, info.s) : sensor.split('/').pop() ?? sensor;
  }

  /** Card as an Overview panel. Sensors whose hardware is gone are skipped (and come back with it). */
  panel(card: CustomCard): Panel {
    const rows = card.rows.flatMap((id) => {
      const info = monitor.info(id);
      return info ? [{ id, label: this.label(card, id), sensor: info.s }] : [];
    });
    return { id: card.id, title: card.title, groups: [{ name: '', tone: 'data', rows }] };
  }

  create(first?: string): string {
    const id = `custom-${Date.now().toString(36)}`;
    const n = this.list.length + 1;
    settings.update((v) => {
      v.customCards = [...(v.customCards ?? []), { id, title: n === 1 ? 'My card' : `My card ${n}`, rows: first ? [first] : [] }];
      // new cards start at the top of the first column in every saved arrangement
      for (const k of Object.keys(v.cardLayouts ?? {})) {
        const cols = v.cardLayouts[k];
        if (cols?.length) cols[0] = [id, ...cols[0]];
      }
    });
    this.editing = id;
    return id;
  }

  remove(id: string) {
    settings.update((v) => {
      v.customCards = (v.customCards ?? []).filter((c) => c.id !== id);
    });
    if (this.editing === id) this.editing = null;
  }

  private change(id: string, fn: (c: CustomCard) => void) {
    settings.update((v) => {
      const c = (v.customCards ?? []).find((x) => x.id === id);
      if (c) fn(c);
    });
  }

  rename(id: string, title: string) {
    this.change(id, (c) => (c.title = title.trim() || 'My card'));
  }

  renameRow(id: string, sensor: string, name: string) {
    this.change(id, (c) => {
      c.names = { ...(c.names ?? {}) };
      if (name.trim()) c.names[sensor] = name.trim();
      else delete c.names[sensor];
    });
  }

  add(id: string, sensor: string, idx?: number) {
    this.change(id, (c) => (c.rows = placeRow(c.rows, sensor, idx ?? c.rows.length)));
  }

  removeRow(id: string, sensor: string) {
    this.change(id, (c) => {
      c.rows = c.rows.filter((r) => r !== sensor);
      if (c.names?.[sensor]) {
        c.names = { ...c.names };
        delete c.names[sensor];
      }
    });
  }

  has(id: string, sensor: string) {
    return !!this.byId(id)?.rows.includes(sensor);
  }

  // ---------- dragging a sensor ----------

  /** Start dragging a sensor row (from a card, or from the picker when `from` is null). */
  grab(e: PointerEvent, sensor: string, from: string | null, label: string) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, input')) return;
    e.stopPropagation();
    const sx = e.clientX, sy = e.clientY;
    let started = false;
    const move = (ev: PointerEvent) => {
      if (!started) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        started = true;
        document.documentElement.classList.add('dragging');
        this.drag = { sensor, from, label, x: ev.clientX, y: ev.clientY, over: null };
      }
      const d = this.drag!;
      d.x = ev.clientX;
      d.y = ev.clientY;
      d.over = this.targetAt(ev.clientX, ev.clientY, d);
      autoscroll(ev.clientY);
    };
    const end = (commit: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
      document.documentElement.classList.remove('dragging');
      const d = this.drag;
      this.drag = null;
      if (d && commit) this.drop(d);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') end(false); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
  }

  private targetAt(x: number, y: number, d: RowDrag): DropTarget {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    if (el?.closest('[data-newcard]')) return 'new';
    const card = el?.closest<HTMLElement>('[data-custom]');
    if (card) {
      const id = card.dataset.custom!;
      const rows = [...card.querySelectorAll<HTMLElement>('[data-row]')].filter((r) => !(id === d.from && r.dataset.row === d.sensor));
      let idx = rows.length;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i].getBoundingClientRect();
        if (y < r.top + r.height / 2) { idx = i; break; }
      }
      return { card: id, idx };
    }
    if (el?.closest('[data-picker]')) return null;
    return d.from ? 'remove' : null;
  }

  private drop(d: RowDrag) {
    const t = d.over;
    if (t === 'new') {
      if (d.from) this.removeRow(d.from, d.sensor);
      this.create(d.sensor);
    } else if (t === 'remove') {
      if (d.from) this.removeRow(d.from, d.sensor);
    } else if (t) {
      const name = d.from ? this.byId(d.from)?.names?.[d.sensor] : undefined;
      if (d.from && d.from !== t.card) this.removeRow(d.from, d.sensor);
      this.add(t.card, d.sensor, t.idx);
      if (name && d.from !== t.card) this.renameRow(t.card, d.sensor, name);
    }
  }
}

function autoscroll(y: number) {
  const main = document.querySelector('main');
  if (!main) return;
  const r = main.getBoundingClientRect();
  if (y < r.top + 50) main.scrollTop -= 14;
  else if (y > r.bottom - 50) main.scrollTop += 14;
}

export const cards = new Cards();
