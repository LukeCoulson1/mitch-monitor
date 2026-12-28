// A plain-text report Mitch can send when something looks wrong: versions, settings, recent errors,
// the service log, and every sensor with its current value.

import { monitor } from './store.svelte.ts';
import { settings } from './settings.svelte.ts';
import { updates } from './updates.svelte.ts';
import { errors } from './errlog.ts';
import { invokeSafe, inTauri } from './source.ts';
import { listSessions } from './sessions.svelte.ts';

export async function buildDiagnostics(): Promise<string> {
  const v = settings.v;
  const sessions = await listSessions().catch(() => []);
  const log = inTauri ? ((await invokeSafe<string>('service_log_tail', { lines: 80 })) ?? '') : '';
  const lines: string[] = [];
  lines.push('Mitch Monitor diagnostics', `Created ${new Date().toISOString()}`, '');
  lines.push(`App ${updates.current || '–'} · service ${monitor.hello?.version ?? '–'} · ${monitor.demo ? 'demo data' : monitor.connected ? 'connected' : 'not connected'}`);
  lines.push(`PawnIO ${monitor.hello?.pawnio ? 'installed' : 'missing'} · admin ${monitor.hello?.admin ?? '–'} · ${navigator.userAgent}`);
  lines.push(`Window ${window.innerWidth}×${window.innerHeight} · ${sessions.length} saved sessions`);
  lines.push('', '== Settings');
  lines.push(JSON.stringify({ tempUnit: v.tempUnit, intervalMs: v.intervalMs, compact: v.compact, cardLayouts: v.cardLayouts,
    customCards: v.customCards.map((c) => ({ title: c.title, rows: c.rows.length })), widget: v.widget,
    gameDetection: v.gameDetection, gameAllow: v.gameAllow, gameDeny: v.gameDeny, overrides: Object.keys(v.overrides).length }));
  lines.push('', '== Recent errors');
  const errs = errors();
  if (!errs.length) lines.push('none');
  for (const e of errs) lines.push(`${new Date(e.t).toISOString()} [${e.where}] ${e.msg}`);
  lines.push('', '== Service log (last lines)', log || '(not available)');
  lines.push('', '== Sensors (id | type | name | now)');
  for (const h of monitor.inventory) {
    if (h.kind === 'Network' && !h.sensors.some((s) => (monitor.values[s.id] ?? 0) > 0)) continue;
    lines.push(`# ${h.kind} · ${h.name} · ${h.id}${h.parent ? ' (in ' + h.parent + ')' : ''}`);
    for (const s of h.sensors) {
      const x = monitor.values[s.id];
      lines.push(`${s.id} | ${s.type} | ${s.name} | ${x == null ? '–' : x + (s.unit ? ' ' + s.unit : '')}`);
    }
  }
  return lines.join('\n');
}

export function diagnosticsFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `MitchMonitor-diagnostics-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.txt`;
}
