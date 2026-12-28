// Keeps the last few app errors (in this window and across restarts) for the diagnostics report.

const KEY = 'mitch-monitor.errors.v1';
const MAX = 40;

export interface ErrEntry { t: number; where: string; msg: string }

function load(): ErrEntry[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}

export function logError(where: string, e: unknown) {
  const msg = e instanceof Error ? `${e.message}${e.stack ? '\n' + e.stack.split('\n').slice(1, 6).join('\n') : ''}` : String(e);
  const all = [...load(), { t: Date.now(), where, msg: msg.slice(0, 2000) }].slice(-MAX);
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage full: skip */ }
}

export function errors(): ErrEntry[] {
  return load();
}

/** Catch everything this window doesn't handle itself. */
export function captureErrors() {
  window.addEventListener('error', (e) => logError('window', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => logError('promise', e.reason));
}
