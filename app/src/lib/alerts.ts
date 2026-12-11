// Desktop notifications for things worth knowing about while gaming.

import { monitor } from './store.svelte.ts';
import { settings } from './settings.svelte.ts';
import { limitsFor } from './curate.ts';
import { inTauri } from './source.ts';
import { withUnit } from './format.ts';

let permission: boolean | null = null;

export async function notify(title: string, body: string) {
  if (!settings.v.alerts) return;
  if (!inTauri) {
    console.info(`[notification] ${title}: ${body}`);
    return;
  }
  const n = await import('@tauri-apps/plugin-notification');
  if (permission == null) {
    permission = await n.isPermissionGranted();
    if (!permission) permission = (await n.requestPermission()) === 'granted';
  }
  if (permission) n.sendNotification({ title, body });
}

const SUSTAIN = 5;
const COOLDOWN_MS = 10 * 60_000;
const over = new Map<string, number>();
const lastSent = new Map<string, number>();
let lastWhea: number | null = null;

function check() {
  const layout = monitor.layout;
  if (!layout || monitor.demo) return;

  for (const p of Object.values(layout.panels)) {
    for (const g of p.groups) for (const r of g.rows) {
      const info = monitor.info(r.id);
      const v = monitor.value(r.id);
      if (!info || v == null || info.s.type !== 'Temperature') continue;
      const lim = limitsFor(info.hw, info.s);
      if (!lim || v < lim.crit || v >= 150) { over.delete(r.id); continue; }
      const n = (over.get(r.id) ?? 0) + 1;
      over.set(r.id, n);
      if (n === SUSTAIN && Date.now() - (lastSent.get(r.id) ?? 0) > COOLDOWN_MS) {
        lastSent.set(r.id, Date.now());
        void notify(`${p.title}: ${r.label} is hot`, `${withUnit(info.s, v, settings.v.tempUnit)} for ${SUSTAIN} seconds.`);
      }
    }
  }

  const whea = monitor.value(layout.key.whea);
  if (whea != null) {
    if (lastWhea != null && whea > lastWhea) {
      void notify('WHEA hardware error logged', `${whea - lastWhea} new error${whea - lastWhea > 1 ? 's' : ''} since the last check (${whea} since boot). An overclock may be unstable.`);
    }
    lastWhea = whea;
  }
}

export function startAlerts() {
  monitor.onTick(check);
}
