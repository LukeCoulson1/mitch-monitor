// Session files Mitch can keep outside the app (USB stick, cloud drive), so a reinstall or a
// reformat doesn't lose them. A file holds one or more sessions as plain JSON.

import type { SessionData, SessionSummary } from './sessions.svelte.ts';

export const FORMAT = 'mitch-monitor-sessions';
export const EXT = 'mmsession';

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function bundle(ds: SessionData[]): string {
  return JSON.stringify({ format: FORMAT, version: 1, sessions: ds });
}

/** Check one session from a file and fill in anything older versions didn't record. */
function clean(x: unknown): SessionData | null {
  const d = x as SessionData;
  const s = d?.summary;
  if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !ID.test(s.id) || typeof s.game !== 'string') return null;
  if (!Number.isFinite(s.start) || !Number.isFinite(s.end) || !Array.isArray(d.t)) return null;
  if (typeof d.series !== 'object' || d.series === null || typeof d.stats !== 'object' || d.stats === null) return null;
  return {
    ...d,
    summary: { ...s, cpuName: s.cpuName ?? '', gpuName: s.gpuName ?? '', verdict: s.verdict ?? '' },
    health: d.health ?? { nearLimitSec: 0, nearLimitWhat: '', wheaDelta: null, gpuBoundPct: null, pingAvg: null },
    voltages: Array.isArray(d.voltages) ? d.voltages : [],
  };
}

/**
 * Sessions in a saved file. Takes a file saved by Mitch Monitor, or a single session file copied
 * straight out of the app's data folder ({id}.json). Throws with a message Mitch can read.
 */
export function parseSessionFile(text: string): { sessions: SessionData[]; bad: number } {
  let j: unknown;
  try { j = JSON.parse(text); } catch { throw new Error("This file isn't a Mitch Monitor session file, or it's damaged."); }
  const o = j as { format?: string; sessions?: unknown[] };
  const raw = o?.format === FORMAT && Array.isArray(o.sessions) ? o.sessions : (j as SessionData)?.summary ? [j] : null;
  if (!raw) throw new Error("This file isn't a Mitch Monitor session file.");
  const sessions = raw.map(clean).filter((d): d is SessionData => d !== null);
  if (!sessions.length) throw new Error('No sessions in this file could be read.');
  return { sessions, bad: raw.length - sessions.length };
}

/** "Fortnite 2026-12-16.mmsession", or "Mitch Monitor sessions 2026-12-28 (12).mmsession" */
export function exportFileName(sums: SessionSummary[], now = new Date()): string {
  const day = (t: number | Date) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const safe = (s: string) => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Game';
  if (sums.length === 1) return `${safe(sums[0].game)} ${day(sums[0].start)}.${EXT}`;
  return `Mitch Monitor sessions ${day(now)} (${sums.length}).${EXT}`;
}
