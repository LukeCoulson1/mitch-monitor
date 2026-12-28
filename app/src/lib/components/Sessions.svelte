<script lang="ts">
  import { onMount } from 'svelte';
  import { listSessions, loadSession, deleteSession, demoSession, recorder, prettyGame, exportSessions, importSessions, type SessionData, type SessionSummary } from '../sessions.svelte.ts';
  import { EXT } from '../sessionfile.ts';
  import { monitor } from '../store.svelte.ts';
  import { longDuration, duration } from '../format.ts';
  import Recap from './Recap.svelte';
  import Compare from './Compare.svelte';

  let items = $state<SessionSummary[]>([]);
  let open = $state<SessionData | null>(null);

  async function refresh() {
    items = await listSessions();
  }
  onMount(() => {
    void refresh();
    if (location.hash === '#sessions/demo') open = demoSession();
  });
  $effect(() => {
    void recorder.lastSaved;
    void refresh();
  });

  async function show(id: string) {
    fileMsg = '';
    open = id === 'demo' ? demoSession() : await loadSession(id);
  }

  // ---------- picking sessions: two to compare, or any number to save to a file ----------
  let mode = $state<'compare' | 'save' | null>(null);
  const picking = $derived(mode !== null);
  let picked = $state<string[]>([]);
  let compare = $state<[SessionData, SessionData] | null>(null);
  let pickMsg = $state('');
  const pickedGame = $derived(mode === 'compare' ? items.find((s) => s.id === picked[0])?.game : undefined);
  function startPicking(m: 'compare' | 'save', first?: string) {
    mode = m;
    picked = first ? [first] : [];
    pickMsg = '';
    fileMsg = '';
    open = null;
  }
  function stopPicking() {
    mode = null;
    picked = [];
    pickMsg = '';
  }
  function togglePick(id: string) {
    picked = picked.includes(id) ? picked.filter((x) => x !== id) : mode === 'compare' ? [...picked, id].slice(-2) : [...picked, id];
  }

  // ---------- session files ----------
  let fileMsg = $state('');
  let fileBusy = $state(false);
  let fileInput = $state<HTMLInputElement>();
  async function saveToFile(ids: string[]) {
    const sums = items.filter((s) => ids.includes(s.id));
    if (!sums.length) return;
    fileBusy = true;
    try {
      const where = await exportSessions(sums);
      if (where) {
        fileMsg = `Saved ${sums.length === 1 ? 'the session' : `${sums.length} sessions`} to ${where}. Keep it on a USB stick or cloud drive and use Import to bring it back.`;
        stopPicking();
      }
    } catch (e) {
      fileMsg = `Couldn't save: ${e instanceof Error ? e.message : String(e)}`;
    } finally { fileBusy = false; }
  }
  async function importFiles(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    if (!files.length) return;
    fileBusy = true;
    try {
      const r = await importSessions(files);
      const parts = [r.added ? `Added ${r.added} session${r.added === 1 ? '' : 's'}.` : 'No new sessions added.'];
      if (r.already) parts.push(`${r.already} ${r.already === 1 ? 'was' : 'were'} already here.`);
      fileMsg = [...parts, ...r.problems].join(' ');
      await refresh();
    } finally { fileBusy = false; }
  }
  async function runCompare() {
    const ds = await Promise.all(picked.map((id) => loadSession(id)));
    if (ds.some((d) => !d)) { pickMsg = "One of those sessions couldn't be opened."; return; }
    const [x, y] = (ds as SessionData[]).sort((p, q) => p.summary.start - q.summary.start);
    compare = [x, y];
    stopPicking();
  }
  const rig = (s: SessionSummary) => [s.cpuName, s.gpuName].filter(Boolean).join(' · ');
  async function remove(id: string) {
    await deleteSession(id);
    if (open?.summary.id === id) open = null;
    await refresh();
  }
  const fmtDate = (t: number) => new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const r = (x: number | null) => (x == null ? '–' : Math.round(x).toString());
</script>

{#if compare}
  <Compare a={compare[0]} b={compare[1]} onback={() => (compare = null)} />
{:else if open}
  <Recap data={open} onback={() => { open = null; fileMsg = ''; }} onchange={(d) => { open = d; void refresh(); }}
    oncompare={open.summary.id === 'demo' || items.length < 2 ? undefined : () => startPicking('compare', open!.summary.id)}
    onsave={open.summary.id === 'demo' ? undefined : () => saveToFile([open!.summary.id])} notice={fileMsg} />
{:else}
  <div class="page">
    <div>
      <h1>Game sessions</h1>
      <span class="dim">Mitch Monitor records every fullscreen game automatically and keeps a recap when you close it (sessions shorter than a minute are skipped).</span>
    </div>

    {#if picking}
      <div class="glass pickbar on">
        {#if mode === 'compare'}
          <span>{picked.length === 0 ? 'Pick two sessions to compare.' : picked.length === 1 ? `Now pick a second session${pickedGame ? `, e.g. ${pickedGame} on your other setup` : ''}.` : 'Ready to compare.'} {pickMsg}</span>
          <span class="pbtns">
            <button class="btn primary" disabled={picked.length !== 2} onclick={runCompare}>Compare</button>
            <button class="btn" onclick={stopPicking}>Cancel</button>
          </span>
        {:else}
          <span>{picked.length ? `${picked.length} selected.` : 'Pick the sessions to save.'}</span>
          <span class="pbtns">
            <button class="btn" onclick={() => (picked = picked.length === items.length ? [] : items.map((s) => s.id))}>{picked.length === items.length ? 'Select none' : 'Select all'}</button>
            <button class="btn primary" disabled={!picked.length || fileBusy} onclick={() => saveToFile(picked)}>Save to file…</button>
            <button class="btn" onclick={stopPicking}>Cancel</button>
          </span>
        {/if}
      </div>
    {:else}
      <div class="glass pickbar">
        <span class="dim">Compare sessions side by side, or save them to a file so they survive a reinstall or a reformat.</span>
        <span class="pbtns">
          {#if items.length >= 2}<button class="btn" onclick={() => startPicking('compare')}>Compare sessions</button>{/if}
          {#if items.length}<button class="btn" onclick={() => startPicking('save')}>Save sessions…</button>{/if}
          <button class="btn" disabled={fileBusy} onclick={() => fileInput?.click()}>Import…</button>
        </span>
      </div>
    {/if}
    <input bind:this={fileInput} type="file" accept=".{EXT},.json" multiple hidden onchange={importFiles} />
    {#if fileMsg}<div class="glass filemsg">{fileMsg}</div>{/if}

    {#if recorder.current}
      <div class="glass now">
        <span class="dot"></span>
        <span>Recording <strong>{prettyGame(recorder.current.game)}</strong> · {duration(Date.now() - recorder.current.start + monitor.ticks * 0)}</span>
      </div>
    {/if}

    <div class="list">
      {#each items as s (s.id)}
        <div class="glass item" class:picked={picked.includes(s.id)} class:same={picking && !!pickedGame && s.game === pickedGame && !picked.includes(s.id)}>
          <button class="open" onclick={() => (picking ? togglePick(s.id) : show(s.id))} aria-pressed={picking ? picked.includes(s.id) : undefined}>
            <div class="title">{#if picking}<span class="box">{picked.includes(s.id) ? '✓' : ''}</span>{/if}{s.game}</div>
            <div class="dim">{fmtDate(s.start)} · {longDuration(s.end - s.start)}</div>
            {#if rig(s)}<div class="rigline">{rig(s)}</div>{/if}
            <div class="kpis">
              <span><span class="lbl">Avg FPS</span> <span class="num">{r(s.avgFps)}</span></span>
              <span><span class="lbl">1% low</span> <span class="num" style="color:var(--yellow)">{r(s.low1)}</span></span>
              <span><span class="lbl">CPU peak</span> <span class="num">{r(s.cpuTempMax)}°</span></span>
              <span><span class="lbl">GPU peak</span> <span class="num">{r(s.gpuTempMax)}°</span></span>
            </div>
            <div class="verdict">{s.verdict}</div>
          </button>
          {#if !picking}<button class="btn danger del" onclick={() => remove(s.id)} aria-label="Delete {s.game} session">Delete</button>{/if}
        </div>
      {:else}
        <div class="glass empty">
          <p>No sessions yet. Launch a game in fullscreen or borderless and it will be recorded automatically.</p>
          <button class="btn" onclick={() => show('demo')}>See an example recap</button>
        </div>
      {/each}
    </div>
  </div>
{/if}

<style>
  .page { display: flex; flex-direction: column; gap: 14px; }
  h1 { margin: 0 0 4px; font-size: 22px; letter-spacing: -0.02em; }
  .dim { color: var(--dim); font-size: 13px; }
  .now { border-radius: 14px; padding: 12px 16px; display: flex; gap: 10px; align-items: center; font-size: 14px; }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--red); box-shadow: 0 0 10px var(--red); }
  .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 14px; }
  .item { border-radius: 18px; position: relative; }
  .open { display: flex; flex-direction: column; gap: 6px; width: 100%; text-align: left; border: 0; background: none; padding: 16px 18px; cursor: pointer; border-radius: 18px; }
  .open:hover { background: rgba(255, 255, 255, 0.04); }
  .title { font-size: 17px; font-weight: 600; }
  .kpis { display: flex; gap: 16px; flex-wrap: wrap; font-size: 15px; margin-top: 4px; }
  .verdict { font-size: 12px; color: var(--dim); }
  .del { position: absolute; top: 14px; right: 14px; }
  .rigline { font-size: 12px; color: var(--faint); }
  .pickbar { border-radius: 14px; padding: 10px 16px; display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 13px; }
  .pickbar.on { border: 1px solid rgba(10, 132, 255, 0.5); }
  .pbtns { display: flex; gap: 8px; flex-shrink: 0; }
  .filemsg { border-radius: 14px; padding: 10px 16px; font-size: 13px; color: var(--dim); word-break: break-word; }
  .item.picked { outline: 2px solid var(--blue); }
  .item.same { outline: 1px dashed rgba(10, 132, 255, 0.55); }
  .box { display: inline-flex; width: 18px; height: 18px; margin-right: 8px; border-radius: 5px; border: 1.5px solid rgba(255, 255, 255, 0.35); align-items: center; justify-content: center; font-size: 12px; vertical-align: -2px; }
  .empty { border-radius: 18px; padding: 20px; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
  .empty p { margin: 0; color: var(--dim); }
</style>
