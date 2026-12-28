<script lang="ts">
  import { onMount } from 'svelte';
  import { settings, type WidgetItem } from '../settings.svelte.ts';
  import { monitor } from '../store.svelte.ts';
  import { send, inTauri, invokeSafe } from '../source.ts';
  import { updates } from '../updates.svelte.ts';
  import { buildDiagnostics, diagnosticsFileName } from '../diagnostics.ts';

  let autostart = $state<boolean | null>(null);
  onMount(async () => {
    if (!inTauri) return;
    const a = await import('@tauri-apps/plugin-autostart');
    autostart = await a.isEnabled().catch(() => null);
  });
  async function setAutostart(on: boolean) {
    const a = await import('@tauri-apps/plugin-autostart');
    if (on) await a.enable(); else await a.disable();
    autostart = await a.isEnabled();
  }

  function setInterval_(ms: number) {
    settings.update((v) => (v.intervalMs = ms));
    send({ cmd: 'interval', ms });
  }
  function setPing(host: string) {
    settings.update((v) => (v.pingHost = host));
    send({ cmd: 'pingHost', host });
  }
  function widgetChanged() {
    settings.save();
    void invokeSafe('set_widget', { enabled: settings.v.widget.enabled, clickThrough: settings.v.widget.clickThrough });
  }
  function gameRulesChanged() {
    settings.save();
    void invokeSafe('set_game_rules', { enabled: settings.v.gameDetection, allow: settings.v.gameAllow, deny: settings.v.gameDeny });
  }

  const widgetItems: { id: WidgetItem; label: string }[] = [
    { id: 'fps', label: 'FPS' }, { id: 'low1', label: '1% low' }, { id: 'frametime', label: 'Frametime' }, { id: 'latency', label: 'Display latency' },
    { id: 'cpuTemp', label: 'CPU temperature' }, { id: 'cpuPower', label: 'CPU power' }, { id: 'gpuHot', label: 'GPU hot spot' },
    { id: 'gpuTemp', label: 'GPU temperature' }, { id: 'gpuPower', label: 'GPU power' }, { id: 'ping', label: 'Ping' },
  ];
  function toggleItem(id: WidgetItem) {
    const items = settings.v.widget.items;
    settings.v.widget.items = items.includes(id) ? items.filter((x) => x !== id) : [...items, id];
    widgetChanged();
  }
  let allowText = $state(settings.v.gameAllow.join(', '));
  let denyText = $state(settings.v.gameDeny.join(', '));
  const parseList = (s: string) => s.split(/[,\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

  // ---------- diagnostics ----------
  let diagMsg = $state('');
  let diagBusy = $state(false);
  async function saveReport() {
    diagBusy = true;
    try {
      const path = await invokeSafe<string>('save_diagnostics', { name: diagnosticsFileName(), text: await buildDiagnostics() });
      diagMsg = path ? `Saved to ${path}` : 'Could not save the report.';
    } finally { diagBusy = false; }
  }
  async function copyReport() {
    diagBusy = true;
    try {
      await navigator.clipboard.writeText(await buildDiagnostics());
      diagMsg = 'Copied. It is long, so paste it into a file or a message that takes attachments.';
    } catch { diagMsg = 'Could not copy to the clipboard.'; }
    finally { diagBusy = false; }
  }
</script>

<div class="page">
  <h1>Settings</h1>

  <div class="grid">
    <section class="glass card">
      <h2>Display</h2>
      <label class="row"><span>Temperature unit</span>
        <select value={settings.v.tempUnit} onchange={(e) => settings.update((v) => (v.tempUnit = (e.currentTarget as HTMLSelectElement).value as 'C' | 'F'))}>
          <option value="C">Celsius (°C)</option><option value="F">Fahrenheit (°F)</option>
        </select></label>
      <label class="row"><span>Update every</span>
        <select value={String(settings.v.intervalMs)} onchange={(e) => setInterval_(Number((e.currentTarget as HTMLSelectElement).value))}>
          <option value="500">0.5 seconds</option><option value="1000">1 second</option><option value="2000">2 seconds</option>
        </select></label>
      <div class="row"><span>Card layout <span class="hint">drag cards on the Overview to rearrange them. Your own cards are kept</span></span>
        <button class="btn" disabled={!Object.keys(settings.v.cardLayouts ?? {}).length} onclick={() => settings.update((v) => (v.cardLayouts = {}))}>Reset to default</button></div>
      <label class="row"><span>Compact rows</span><input type="checkbox" bind:checked={settings.v.compact} onchange={() => settings.save()} /></label>
    </section>

    <section class="glass card">
      <h2>App</h2>
      {#if autostart !== null}
        <label class="row"><span>Start with Windows <span class="hint">opens quietly in the tray</span></span><input type="checkbox" checked={autostart} onchange={(e) => setAutostart((e.currentTarget as HTMLInputElement).checked)} /></label>
      {/if}
      <label class="row"><span>Closing the window keeps it running in the tray</span><input type="checkbox" bind:checked={settings.v.closeToTray} onchange={() => { settings.save(); void invokeSafe('set_close_to_tray', { enabled: settings.v.closeToTray }); }} /></label>
      <label class="row"><span>Alerts <span class="hint">critical temperatures, WHEA errors, recaps</span></span><input type="checkbox" bind:checked={settings.v.alerts} onchange={() => settings.save()} /></label>
      <label class="row"><span>Ping target</span>
        <input type="text" value={settings.v.pingHost} onchange={(e) => setPing((e.currentTarget as HTMLInputElement).value)} style="width:150px" /></label>
    </section>

    <section class="glass card">
      <h2>Mini widget</h2>
      <label class="row"><span>Show the widget</span><input type="checkbox" bind:checked={settings.v.widget.enabled} onchange={widgetChanged} /></label>
      <label class="row"><span>Click-through <span class="hint">mouse passes through it while gaming</span></span><input type="checkbox" bind:checked={settings.v.widget.clickThrough} onchange={widgetChanged} /></label>
      <label class="row"><span>Style</span>
        <select bind:value={settings.v.widget.style} onchange={widgetChanged}><option value="pill">Slim pill</option><option value="card">Card</option></select></label>
      <div class="chips">
        {#each widgetItems as it}
          <button class="chip" class:on={settings.v.widget.items.includes(it.id)} aria-pressed={settings.v.widget.items.includes(it.id)} onclick={() => toggleItem(it.id)}>{it.label}</button>
        {/each}
      </div>
      <p class="hint">Shows over borderless and windowed games. Exclusive-fullscreen games draw over everything, including the widget. Drag it anywhere; it remembers where you put it.</p>
    </section>

    <section class="glass card">
      <h2>Game detection</h2>
      <label class="row"><span>Detect fullscreen games and capture FPS</span><input type="checkbox" bind:checked={settings.v.gameDetection} onchange={gameRulesChanged} /></label>
      <label class="col"><span>Always treat as a game <span class="hint">exe names, comma separated</span></span>
        <input type="text" bind:value={allowText} onchange={() => { settings.v.gameAllow = parseList(allowText); gameRulesChanged(); }} placeholder="e.g. valorant.exe" /></label>
      <label class="col"><span>Never treat as a game</span>
        <input type="text" bind:value={denyText} onchange={() => { settings.v.gameDeny = parseList(denyText); gameRulesChanged(); }} placeholder="e.g. vlc.exe" /></label>
    </section>

    {#if inTauri}
      <section class="glass card">
        <h2>Updates</h2>
        <div class="row"><span>Installed version</span><span class="num">{updates.current || '–'}</span></div>
        <div class="row"><span>Status</span>
          <span>
            {#if updates.status === 'checking'}Checking…
            {:else if updates.status === 'current'}Up to date
            {:else if updates.status === 'available'}<span style="color:var(--green)">{updates.version} available</span>
            {:else if updates.status === 'downloading'}Downloading {Math.round(updates.progress * 100)}%
            {:else if updates.status === 'installing'}Installing…
            {:else if updates.status === 'error'}<span style="color:var(--orange)" title={updates.error}>Couldn't check (offline?)</span>
            {:else}Checks automatically{/if}
          </span></div>
        <div class="row">
          <span class="hint">Mitch Monitor checks GitHub for new versions when it starts and every 6 hours.</span>
          {#if updates.status === 'available'}
            <button class="btn primary" onclick={() => updates.install()}>Update to {updates.version}</button>
          {:else}
            <button class="btn" disabled={updates.status === 'checking' || updates.status === 'downloading'} onclick={() => updates.check()}>Check now</button>
          {/if}
        </div>
      </section>
    {/if}

    <section class="glass card">
      <h2>Sensor service</h2>
      <div class="row"><span>Status</span><span class="num" style="color:{monitor.connected ? 'var(--green)' : 'var(--red)'}">{monitor.demo ? 'Demo data' : monitor.connected ? 'Connected' : 'Not running'}</span></div>
      <div class="row"><span>Version</span><span class="num">{monitor.hello?.version ?? '–'}</span></div>
      <div class="row"><span>PawnIO driver <span class="hint">needed for CPU and motherboard sensors</span></span><span class="num" style="color:{monitor.hello?.pawnio ? 'var(--green)' : 'var(--orange)'}">{monitor.hello ? (monitor.hello.pawnio ? 'Installed' : 'Missing') : '–'}</span></div>
      <div class="row"><span>Devices · sensors</span><span class="num">{monitor.inventory.length} · {monitor.inventory.reduce((n, h) => n + h.sensors.length, 0)}</span></div>
      {#if inTauri}<button class="btn" onclick={() => invokeSafe('open_data_folder')}>Open logs and data folder</button>{/if}
    </section>

    <section class="glass card">
      <h2>Diagnostics</h2>
      <p class="hint">If something looks wrong, save a report and send it to Luke. It lists your hardware and sensor readings, app settings, recent errors and the sensor service log. No files, accounts or browsing are included.</p>
      <div class="btns">
        {#if inTauri}<button class="btn primary" disabled={diagBusy} onclick={saveReport}>Save report to Desktop</button>{/if}
        <button class="btn" disabled={diagBusy} onclick={copyReport}>Copy report</button>
      </div>
      {#if diagMsg}<p class="hint diag">{diagMsg}</p>{/if}
    </section>
  </div>
</div>

<style>
  .page { display: flex; flex-direction: column; gap: 14px; }
  h1 { margin: 0; font-size: 22px; letter-spacing: -0.02em; }
  h2 { margin: 0 0 4px; font-size: 15px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 14px; align-items: start; }
  .card { border-radius: 18px; padding: 16px 18px; display: flex; flex-direction: column; gap: 6px; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 36px; border-top: 1px solid var(--line); font-size: 13px; }
  .col { display: flex; flex-direction: column; gap: 6px; font-size: 13px; padding-top: 8px; border-top: 1px solid var(--line); }
  .hint { display: block; font-size: 11px; color: var(--faint); margin: 0; }
  input[type='checkbox'] { width: 18px; height: 18px; accent-color: var(--blue); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 8px; border-top: 1px solid var(--line); }
  .chip { border: 1px solid rgba(255, 255, 255, 0.14); background: transparent; color: var(--dim); border-radius: 999px; padding: 5px 10px; font-size: 12px; cursor: pointer; }
  .btns { display: flex; gap: 8px; flex-wrap: wrap; padding-top: 8px; border-top: 1px solid var(--line); }
  .diag { color: var(--dim); word-break: break-all; }
  .chip.on { background: rgba(10, 132, 255, 0.25); border-color: rgba(10, 132, 255, 0.6); color: #fff; }
</style>
