<script lang="ts">
  import { onMount } from 'svelte';
  import { listSessions, loadSession, deleteSession, demoSession, recorder, prettyGame, type SessionData, type SessionSummary } from '../sessions.svelte.ts';
  import { monitor } from '../store.svelte.ts';
  import { longDuration, duration } from '../format.ts';
  import Recap from './Recap.svelte';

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
    open = id === 'demo' ? demoSession() : await loadSession(id);
  }
  async function remove(id: string) {
    await deleteSession(id);
    if (open?.summary.id === id) open = null;
    await refresh();
  }
  const fmtDate = (t: number) => new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const r = (x: number | null) => (x == null ? '–' : Math.round(x).toString());
</script>

{#if open}
  <Recap data={open} onback={() => (open = null)} onchange={(d) => { open = d; void refresh(); }} />
{:else}
  <div class="page">
    <div>
      <h1>Game sessions</h1>
      <span class="dim">Mitch Monitor records every fullscreen game automatically and keeps a recap when you close it (sessions shorter than a minute are skipped).</span>
    </div>

    {#if recorder.current}
      <div class="glass now">
        <span class="dot"></span>
        <span>Recording <strong>{prettyGame(recorder.current.game)}</strong> · {duration(Date.now() - recorder.current.start + monitor.ticks * 0)}</span>
      </div>
    {/if}

    <div class="list">
      {#each items as s (s.id)}
        <div class="glass item">
          <button class="open" onclick={() => show(s.id)}>
            <div class="title">{s.game}</div>
            <div class="dim">{fmtDate(s.start)} · {longDuration(s.end - s.start)}</div>
            <div class="kpis">
              <span><span class="lbl">Avg FPS</span> <span class="num">{r(s.avgFps)}</span></span>
              <span><span class="lbl">1% low</span> <span class="num" style="color:var(--yellow)">{r(s.low1)}</span></span>
              <span><span class="lbl">CPU peak</span> <span class="num">{r(s.cpuTempMax)}°</span></span>
              <span><span class="lbl">GPU peak</span> <span class="num">{r(s.gpuTempMax)}°</span></span>
            </div>
            <div class="verdict">{s.verdict}</div>
          </button>
          <button class="btn danger del" onclick={() => remove(s.id)} aria-label="Delete {s.game} session">Delete</button>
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
  .empty { border-radius: 18px; padding: 20px; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
  .empty p { margin: 0; color: var(--dim); }
</style>
