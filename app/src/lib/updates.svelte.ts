// Checks GitHub Releases for a newer Mitch Monitor, tells the user, and installs it on request.
// Updates are signed; the app only installs packages signed with the release key.

import type { Update } from '@tauri-apps/plugin-updater';
import { inTauri } from './source.ts';
import { notify } from './alerts.ts';

const NOTIFIED = 'mitch-monitor.update-notified';
const CHECK_EVERY = 6 * 3600_000;

type Status = 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'installing' | 'error';

class Updates {
  current = $state('');
  status = $state<Status>('idle');
  version = $state<string | null>(null);
  notes = $state('');
  progress = $state(0);
  error = $state<string | null>(null);
  lastChecked = $state<number | null>(null);
  /** hidden for this run of the app ("Later") */
  dismissed = $state(false);
  #update: Update | null = null;

  async start() {
    if (!inTauri) return;
    const { getVersion } = await import('@tauri-apps/api/app');
    this.current = await getVersion();
    setTimeout(() => void this.check(true), 8_000);
    setInterval(() => void this.check(true), CHECK_EVERY);
  }

  async check(background = false) {
    if (!inTauri || this.status === 'downloading' || this.status === 'installing') return;
    this.status = 'checking';
    this.error = null;
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const u = await check();
      this.lastChecked = Date.now();
      if (!u) {
        this.status = 'current';
        return;
      }
      this.#update = u;
      this.version = u.version;
      this.notes = u.body ?? '';
      this.status = 'available';
      if (localStorage.getItem(NOTIFIED) !== u.version) {
        localStorage.setItem(NOTIFIED, u.version);
        void notify('Mitch Monitor update available', `Version ${u.version} is ready to install. Open Mitch Monitor to update.`);
      }
    } catch (e) {
      // offline or GitHub unreachable: stay quiet in the background, report when asked
      this.status = background ? 'idle' : 'error';
      this.error = String(e);
    }
  }

  async install() {
    const u = this.#update;
    if (!u) return;
    this.status = 'downloading';
    this.progress = 0;
    let total = 0, got = 0;
    try {
      await u.downloadAndInstall((ev) => {
        if (ev.event === 'Started') total = ev.data.contentLength ?? 0;
        else if (ev.event === 'Progress') {
          got += ev.data.chunkLength;
          this.progress = total ? got / total : 0;
        } else if (ev.event === 'Finished') this.status = 'installing';
      });
      // On Windows the installer takes over and closes the app; elsewhere restart ourselves.
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (e) {
      this.status = 'error';
      this.error = String(e);
    }
  }
}

export const updates = new Updates();
