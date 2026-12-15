// Connects the UI to the sensor service: through the Tauri shell when running as the app,
// or to the demo generator when opened in a plain browser (npm run dev) or with ?demo.

import type { ServiceMessage } from './types.ts';
import { monitor } from './store.svelte.ts';
import { startMock } from './mock.ts';

export const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let sendImpl: (cmd: object) => void = () => {};

/** Send a command to the sensor service, e.g. {cmd:'interval', ms:500}. */
export function send(cmd: object) {
  sendImpl(cmd);
}

export async function invokeSafe<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  if (!inTauri) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    console.error(cmd, e);
    return null;
  }
}

interface Snapshot {
  connected: boolean;
  error: string | null;
  hello: string | null;
  inventory: string | null;
}

export async function connect(onConnected?: () => void): Promise<void> {
  const demo = !inTauri || new URLSearchParams(location.search).has('demo');
  if (demo) {
    monitor.demo = true;
    monitor.connected = true;
    startMock((m) => monitor.handle(m));
    onConnected?.();
    return;
  }

  const { listen } = await import('@tauri-apps/api/event');
  const { invoke } = await import('@tauri-apps/api/core');
  sendImpl = (cmd) => void invoke('send_command', { line: JSON.stringify(cmd) }).catch(() => {});

  await listen<string>('mm-line', (e) => {
    try {
      monitor.handle(JSON.parse(e.payload) as ServiceMessage);
    } catch (err) {
      console.error('bad line', err);
    }
  });
  await listen<{ pid: number; fg: boolean; cursor: boolean | null }>('mm-focus', (e) => {
    monitor.handle({ type: 'focus', ...e.payload });
  });
  await listen<{ connected: boolean; error: string | null }>('mm-status', (e) => {
    const was = monitor.connected;
    monitor.connected = e.payload.connected;
    monitor.error = e.payload.error;
    if (e.payload.connected && !was) onConnected?.();
  });

  const snap = await invoke<Snapshot>('snapshot');
  monitor.connected = snap.connected;
  monitor.error = snap.error;
  if (snap.hello) monitor.handle(JSON.parse(snap.hello));
  if (snap.inventory) monitor.handle(JSON.parse(snap.inventory));
  if (snap.connected) onConnected?.();
}
