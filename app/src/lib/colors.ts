import { limitsFor, type Tone } from './curate.ts';
import { monitor } from './store.svelte.ts';

export const toneColor: Record<Tone, string> = {
  temp: 'var(--cyan)',
  volt: 'var(--purple)',
  power: 'var(--yellow)',
  clock: 'var(--yellow)',
  fan: 'var(--green)',
  health: 'var(--green)',
  load: 'var(--cyan)',
  data: 'var(--cyan)',
};

/** Colour for a live value: normal text, amber near the limit, red past it. */
export function valueColor(id: string | undefined, v: number | null): string {
  if (!id || v == null) return 'var(--text)';
  const info = monitor.info(id);
  if (!info) return 'var(--text)';
  const lim = limitsFor(info.hw, info.s);
  if (!lim) return 'var(--text)';
  if (v >= lim.crit) return 'var(--red)';
  if (v >= lim.warn) return 'var(--orange)';
  return 'var(--text)';
}

/** Ring colour for a temperature as a share of its limit. */
export function ringColor(pct: number): string {
  if (pct >= 0.92) return 'var(--red)';
  if (pct >= 0.8) return 'var(--orange)';
  if (pct >= 0.6) return 'var(--yellow)';
  return 'var(--cyan)';
}

/** How many visible sensors are currently past their warning limit. */
export function warningCount(): number {
  const layout = monitor.layout;
  if (!layout) return 0;
  let n = 0;
  for (const p of Object.values(layout.panels))
    for (const g of p.groups)
      for (const r of g.rows) {
        const v = monitor.value(r.id);
        const info = monitor.info(r.id);
        if (v == null || !info) continue;
        const lim = limitsFor(info.hw, info.s);
        if (lim && v >= lim.warn && v < 150) n++;
      }
  return n;
}
