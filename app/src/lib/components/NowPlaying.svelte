<script lang="ts">
  import { monitor } from '../store.svelte.ts';
  import { duration } from '../format.ts';
  import { prettyGame, recorder } from '../sessions.svelte.ts';
  import Spark from './Spark.svelte';

  const k = $derived(monitor.layout?.key ?? {});
  const g = $derived(monitor.game);
  const live = $derived(!!g && g.capturing);
  const f = (id: string | undefined, d = 0) => {
    const v = monitor.value(id);
    return v == null ? '–' : v.toFixed(d);
  };
  const items = $derived([
    { l: 'FPS', v: f(k.fps), u: '', c: 'var(--text)' },
    { l: '1% low', v: f(k.low1), u: '', c: 'var(--yellow)' },
    { l: '0.1% low', v: f(k.low01), u: '', c: 'var(--yellow)' },
    { l: 'Frametime', v: f(k.frametime, 1), u: 'ms', c: 'var(--text)' },
    { l: 'Display latency', v: f(k.latency, 0), u: 'ms', c: 'var(--text)' },
    { l: 'Ping', v: f(k.ping, 0), u: 'ms', c: 'var(--green)' },
    { l: 'GPU load', v: f(k.gpuLoad, 0), u: '%', c: 'var(--text)' },
  ]);
  const paused = $derived(recorder.phase === 'm' || recorder.phase === 'l' || recorder.phase === 'a');
  const state = $derived(
    recorder.phase === 'm' ? 'In a menu or lobby' : recorder.phase === 'l' ? 'Loading' : recorder.phase === 'a' ? 'Alt-tabbed' : 'Now playing');
  const ft = $derived(monitor.ticks >= 0 ? monitor.series(k.frametime, 90) : []);
</script>

{#if live && g}
  <section class="glass strip" aria-label="Now playing">
    <div class="who">
      <span class="dot" class:paused></span>
      <div title="Session average and 1% / 0.1% lows count gameplay only. Menus, lobbies, loading screens and alt-tab time are left out.">
        <div class="lbl">{state} · {duration(Date.now() - g.since)}{#if paused} · <span class="np">not counted</span>{/if}</div>
        <div class="game">{prettyGame(g.name)}</div></div>
    </div>
    {#each items as it}
      <div><div class="lbl">{it.l}</div><div class="num v" style="color:{it.c}">{it.v}{#if it.u}<span class="u"> {it.u}</span>{/if}</div></div>
    {/each}
    <div class="spark"><Spark data={ft} color="var(--cyan)" height={34} label="Frametime, last 90 seconds" /></div>
  </section>
{:else}
  <section class="glass strip idle" aria-label="Game status">
    <span class="lbl">{g?.error ? `FPS capture unavailable: ${g.error}` : 'No game running. FPS, 1% lows and latency appear here automatically when a fullscreen game starts.'}</span>
    <span class="lbl">Ping <span class="num" style="color:var(--green)">{f(k.ping)} ms</span> · jitter {f(k.jitter, 1)} ms · loss {f(k.loss, 0)}%</span>
  </section>
{/if}

<style>
  .strip { border-radius: 16px; padding: 10px 18px; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 26px; }
  .idle { justify-content: space-between; padding: 12px 18px; }
  .who { display: flex; align-items: center; gap: 10px; min-width: 170px; }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--red); box-shadow: 0 0 10px var(--red); animation: pulse 2s ease-in-out infinite; }
  .dot.paused { background: var(--faint); box-shadow: none; animation: none; }
  .np { color: var(--yellow); }
  @keyframes pulse { 50% { opacity: 0.45; } }
  .game { font-weight: 600; font-size: 15px; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .v { font-size: 22px; }
  .u { font-size: 12px; color: var(--dim); font-weight: 500; }
  .spark { flex: 1 1 140px; min-width: 120px; }
</style>
