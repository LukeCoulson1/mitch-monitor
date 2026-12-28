import type { HardwareInfo } from './types.ts';

/**
 * Drop repeated hardware and sensor ids. LHM 0.9.6 gave two RTX 50 sensors the same id; a repeated
 * key in a keyed {#each} breaks the render, so the "All sensors" page never replaced the old page.
 */
export function uniqueIds(hw: HardwareInfo[]): HardwareInfo[] {
  const hwSeen = new Set<string>(), sSeen = new Set<string>();
  const out: HardwareInfo[] = [];
  for (const h of hw) {
    if (hwSeen.has(h.id)) continue;
    hwSeen.add(h.id);
    const sensors = h.sensors.filter((s) => !sSeen.has(s.id) && (sSeen.add(s.id), true));
    out.push(sensors.length === h.sensors.length ? h : { ...h, sensors });
  }
  return out;
}
