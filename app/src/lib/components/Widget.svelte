<script lang="ts">
  import { monitor } from '../store.svelte.ts';
  import { settings, type WidgetItem } from '../settings.svelte.ts';
  import { prettyGame } from '../sessions.svelte.ts';
  import { valueColor } from '../colors.ts';
  import Spark from './Spark.svelte';

  const k = $derived(monitor.layout?.key ?? {});
  const T = $derived(settings.v.tempUnit);
  const deg = (v: number | null) => (v == null ? '–' : `${Math.round(T === 'F' ? v * 9 / 5 + 32 : v)}°`);
  const r = (v: number | null, d = 0) => (v == null ? '–' : v.toFixed(d));

  const defs: Record<WidgetItem, () => { v: string; u: string; c: string; id?: string }> = {
    fps: () => ({ v: r(monitor.value(k.fps)), u: 'FPS', c: '#fff' }),
    low1: () => ({ v: r(monitor.value(k.low1)), u: '1% low', c: 'var(--yellow)' }),
    frametime: () => ({ v: r(monitor.value(k.frametime), 1), u: 'ms', c: '#fff' }),
    latency: () => ({ v: r(monitor.value(k.latency)), u: 'ms lat', c: '#fff' }),
    cpuTemp: () => ({ v: deg(monitor.value(k.cpuTemp)), u: 'CPU', c: valueColor(k.cpuTemp, monitor.value(k.cpuTemp)), id: k.cpuTemp }),
    cpuPower: () => ({ v: r(monitor.value(k.cpuPower)), u: 'CPU W', c: '#fff' }),
    gpuHot: () => ({ v: deg(monitor.value(k.gpuHot ?? k.gpuTemp)), u: k.gpuHot ? 'GPU HS' : 'GPU', c: valueColor(k.gpuHot ?? k.gpuTemp, monitor.value(k.gpuHot ?? k.gpuTemp)) }),
    gpuTemp: () => ({ v: deg(monitor.value(k.gpuTemp)), u: 'GPU', c: valueColor(k.gpuTemp, monitor.value(k.gpuTemp)) }),
    gpuPower: () => ({ v: r(monitor.value(k.gpuPower)), u: 'GPU W', c: '#fff' }),
    ping: () => ({ v: r(monitor.value(k.ping)), u: 'ms', c: 'var(--green)' }),
  };
  const items = $derived(monitor.ticks >= 0 ? settings.v.widget.items.filter((i) => !(i === 'fps' || i === 'low1' || i === 'frametime' || i === 'latency') || monitor.game?.capturing).map((i) => ({ id: i, ...defs[i]() })) : []);
  const ft = $derived(monitor.ticks >= 0 ? monitor.series(k.frametime, 60) : []);

  // Size the transparent window to the widget so empty space never blocks clicks.
  let box = $state<HTMLElement>();
  $effect(() => {
    if (!box || !('__TAURI_INTERNALS__' in window)) return;
    const el = box;
    let last = '';
    const ro = new ResizeObserver(async () => {
      const r = el.getBoundingClientRect();
      const key = `${Math.ceil(r.width)}x${Math.ceil(r.height)}`;
      if (key === last) return;
      last = key;
      const { getCurrentWindow, LogicalSize } = await import('@tauri-apps/api/window');
      await getCurrentWindow().setSize(new LogicalSize(Math.ceil(r.width) + 12, Math.ceil(r.height) + 12));
    });
    ro.observe(el);
    return () => ro.disconnect();
  });
</script>

<div class="wrap" data-tauri-drag-region>
  {#if settings.v.widget.style === 'pill'}
    <div class="pill" data-tauri-drag-region bind:this={box}>
      {#each items as it, i}
        {#if i > 0}<span class="sep" data-tauri-drag-region></span>{/if}
        <span class="it" data-tauri-drag-region><span class="num v" style="color:{it.c}" data-tauri-drag-region>{it.v}</span><span class="u" data-tauri-drag-region>{it.u}</span></span>
      {/each}
      {#if !items.length}<span class="u" data-tauri-drag-region>Mitch Monitor</span>{/if}
    </div>
  {:else}
    <div class="card" data-tauri-drag-region bind:this={box}>
      <div class="hd" data-tauri-drag-region><span data-tauri-drag-region>{monitor.game?.capturing ? prettyGame(monitor.game.name) : 'Mitch Monitor'}</span></div>
      {#if monitor.game?.capturing}
        <div class="big" data-tauri-drag-region><span class="num" data-tauri-drag-region>{r(monitor.value(k.fps))}</span><span class="u" data-tauri-drag-region>FPS · 1% {r(monitor.value(k.low1))}</span></div>
        <Spark data={ft} height={22} color="var(--cyan)" />
      {/if}
      <div class="g" data-tauri-drag-region>
        {#each items.filter((i) => i.id !== 'fps' && i.id !== 'low1') as it}
          <div data-tauri-drag-region><div class="u" data-tauri-drag-region>{it.u}</div><div class="num cv" style="color:{it.c}" data-tauri-drag-region>{it.v}</div></div>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .wrap { height: 100vh; display: flex; align-items: flex-start; justify-content: flex-start; padding: 6px; box-sizing: border-box; cursor: default; }
  .pill, .card {
    background: rgba(20, 22, 32, 0.55); border: 1px solid rgba(255, 255, 255, 0.18);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 6px 20px rgba(0, 0, 0, 0.35);
    backdrop-filter: blur(24px) saturate(180%); color: #fff;
  }
  .pill { border-radius: 999px; padding: 7px 16px; display: inline-flex; align-items: center; gap: 12px; white-space: nowrap; }
  .sep { width: 1px; height: 16px; background: rgba(255, 255, 255, 0.2); }
  .it { display: inline-flex; align-items: baseline; gap: 4px; }
  .v { font-size: 17px; }
  .u { font-size: 11px; font-weight: 500; color: rgba(235, 240, 255, 0.75); }
  .card { width: 210px; border-radius: 18px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
  .hd { font-size: 11px; color: rgba(235, 240, 255, 0.75); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .big { display: flex; align-items: baseline; gap: 6px; }
  .big .num { font-size: 32px; }
  .g { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 10px; }
  .cv { font-size: 15px; }
</style>
