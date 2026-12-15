<script lang="ts">
  import { monitor } from '../store.svelte.ts';
  import { settings } from '../settings.svelte.ts';
  import { duration } from '../format.ts';
  import { warningCount } from '../colors.ts';
  import { send } from '../source.ts';
  import { recorder } from '../sessions.svelte.ts';
  import PanelCard from './PanelCard.svelte';
  import NowPlaying from './NowPlaying.svelte';
  import Chart from './Chart.svelte';
  import SensorPicker from './SensorPicker.svelte';
  import { cards } from '../customcards.svelte.ts';
  import { flip } from 'svelte/animate';
  import { applySaved, moveCard, pack } from '../cardlayout.ts';
  import type { Panel } from '../curate.ts';

  type Lens = 'overview' | 'temps' | 'voltages' | 'clocks' | 'fps' | 'latency';
  const lenses: { id: Lens; label: string; types: string[] | null }[] = [
    { id: 'overview', label: 'Overview', types: null },
    { id: 'temps', label: 'Temps', types: ['Temperature'] },
    { id: 'voltages', label: 'Voltages', types: ['Voltage', 'Current'] },
    { id: 'clocks', label: 'Clocks', types: ['Clock'] },
    { id: 'fps', label: 'FPS', types: ['Load', 'Clock', 'Power'] },
    { id: 'latency', label: 'Latency', types: ['Latency', 'Level', 'Count'] },
  ];
  let lens = $state<Lens>('overview');
  const types = $derived(lenses.find((l) => l.id === lens)!.types);

  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Late night, Mitch' : hour < 12 ? 'Morning, Mitch' : hour < 18 ? 'Afternoon, Mitch' : 'Evening, Mitch';

  const sensorCount = $derived(monitor.layout ? Object.values(monitor.layout.panels).reduce((n, p) => n + p.groups.reduce((m, g) => m + g.rows.length, 0), 0) : 0);
  const warnings = $derived(monitor.ticks >= 0 ? warningCount() : 0);
  const elapsed = $derived(monitor.ticks >= 0 ? duration(Date.now() - monitor.sessionStart) : '');

  // How many card columns fit. Three keeps the hand-tuned layout; fewer re-packs the cards.
  const CARD_MIN = 380, GAP = 14;
  let width = $state(1200);
  const ncols = $derived(Math.max(1, Math.min(3, Math.floor((width + GAP) / (CARD_MIN + GAP)))));

  const est = (p: Panel) =>
    70 + p.groups.reduce((n, g) => n + 30 + g.rows.length * 25, 0) + (p.cores ? Math.ceil(p.cores.length / (p.cores.length > 8 ? 6 : 4)) * 64 : 0) + (p.ring ? 30 : 0);

  // your own cards, as panels
  const customPanels = $derived.by(() => {
    void monitor.layout;
    return Object.fromEntries(cards.list.map((c) => [c.id, cards.panel(c)])) as Record<string, Panel>;
  });
  const panelOf = (id: string): Panel | undefined => customPanels[id] ?? monitor.layout?.panels[id];

  // Card ids per column: the user's dragged order for this column count, else the default.
  const baseIds = $derived.by(() => {
    const l = monitor.layout;
    if (!l) return [] as string[][];
    const custom = cards.list.map((c) => c.id);
    const all = [...custom, ...l.columns.flat().filter((id) => l.panels[id])];
    let fallback: string[][];
    if (ncols === 3) fallback = l.columns.map((c) => c.filter((id) => l.panels[id]));
    else {
      // CPU and GPU first, then the rest in the curated order
      const rank = (id: string) => (id.includes('cpu') ? 0 : id.includes('gpu') ? 1 : 2);
      const order = all.filter((id) => !custom.includes(id)).sort((a, b) => rank(a) - rank(b));
      fallback = pack(order, ncols, (id) => est(l.panels[id]), GAP);
    }
    // your own cards start at the top of the first column
    fallback[0] = [...custom, ...(fallback[0] ?? [])];
    return applySaved(settings.v.cardLayouts?.[String(ncols)], all, fallback, ncols);
  });

  // ---------- drag to rearrange ----------
  type Drag = { id: string; col: number; idx: number; x: number; y: number; offX: number; offY: number; w: number; h: number };
  let drag = $state<Drag | null>(null);
  const colEls: HTMLElement[] = $state([]);
  const canDrag = $derived(lens === 'overview');

  const shownIds = $derived(drag ? moveCard(baseIds, drag.id, drag.col, drag.idx) : baseIds);

  const columns = $derived.by(() => {
    const l = monitor.layout;
    if (!l) return [];
    const keep = (p: Panel | undefined): p is Panel => !!p && (!types || p.groups.some((g) => g.rows.some((r) => types.includes(r.sensor.type))));
    const cols = shownIds.map((col) => col.map((id) => panelOf(id)).filter(keep));
    return lens === 'overview' ? cols : cols.filter((c) => c.length);
  });

  function targetAt(x: number, y: number, id: string) {
    let col = 0, best = Infinity;
    colEls.forEach((el, i) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      const d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      if (d < best) { best = d; col = i; }
    });
    const el = colEls[col];
    if (!el) return { col: 0, idx: 0 };
    const top = el.getBoundingClientRect().top;
    // offsetTop ignores the reflow animation's transforms, so the target doesn't jitter
    const cards = [...el.querySelectorAll<HTMLElement>(':scope > [data-card]')].filter((c) => c.dataset.card !== id);
    let idx = cards.length;
    for (let i = 0; i < cards.length; i++) {
      if (y - top < cards[i].offsetTop + cards[i].offsetHeight / 2) { idx = i; break; }
    }
    return { col, idx };
  }

  function grab(e: PointerEvent, id: string) {
    if (!canDrag || e.button !== 0 || (e.target as HTMLElement).closest('button, input, select, a')) return;
    if (cards.editing && (e.target as HTMLElement).closest('[data-row]')) return;
    const card = e.currentTarget as HTMLElement;
    const sx = e.clientX, sy = e.clientY;
    const scroller = card.closest('main') as HTMLElement | null;
    let started = false, raf = 0;

    const move = (ev: PointerEvent) => {
      if (!started) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        started = true;
        const r = card.getBoundingClientRect();
        const t = targetAt(sx, sy, id);
        drag = { id, ...t, x: ev.clientX, y: ev.clientY, offX: sx - r.left, offY: sy - r.top, w: r.width, h: r.height };
        document.documentElement.classList.add('dragging');
        raf = requestAnimationFrame(tick);
      }
      if (drag) {
        drag.x = ev.clientX;
        drag.y = ev.clientY;
        const t = targetAt(ev.clientX, ev.clientY, id);
        if (t.col !== drag.col || t.idx !== drag.idx) { drag.col = t.col; drag.idx = t.idx; }
      }
    };
    // scroll the page while the card is held near the top or bottom edge
    const tick = () => {
      if (!drag || !scroller) return;
      const r = scroller.getBoundingClientRect();
      const edge = 70;
      const dy = drag.y < r.top + edge ? -(r.top + edge - drag.y) : drag.y > r.bottom - edge ? drag.y - (r.bottom - edge) : 0;
      if (dy) {
        scroller.scrollTop += Math.max(-24, Math.min(24, dy / 3));
        const t = targetAt(drag.x, drag.y, id);
        if (t.col !== drag.col || t.idx !== drag.idx) { drag.col = t.col; drag.idx = t.idx; }
      }
      raf = requestAnimationFrame(tick);
    };
    const end = (commit: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
      cancelAnimationFrame(raf);
      document.documentElement.classList.remove('dragging');
      if (drag && commit) {
        const ids = moveCard(baseIds, drag.id, drag.col, drag.idx);
        settings.update((v) => { v.cardLayouts = { ...(v.cardLayouts ?? {}), [String(ncols)]: ids }; });
      }
      drag = null;
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') end(false); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
  }

  const dragPanel = $derived(drag ? panelOf(drag.id) : undefined);

  function newCard() {
    lens = 'overview';
    cards.create();
  }

  const k = $derived(monitor.layout?.key ?? {});
  const s = (id: string | undefined) => (monitor.ticks >= 0 ? monitor.series(id, 180) : []);

  function reset() {
    monitor.resetStats();
    send({ cmd: 'resetGame' });
    recorder.resetLive();
  }
</script>

<div class="overview" class:picking={!!cards.editing}>
  <div class="top">
    <div class="hello">
      <h1>{greeting}</h1>
      <span class="status">
        {#if !monitor.layout}Waiting for sensors…
        {:else if warnings === 0}All {sensorCount} sensors normal · 0 warnings
        {:else}<span style="color:var(--orange)">{warnings} warning{warnings > 1 ? 's' : ''}</span> · {sensorCount} sensors{/if}
      </span>
    </div>
    <div class="glass seg" role="tablist" aria-label="Focus lens">
      {#each lenses as l}
        <button role="tab" aria-selected={lens === l.id} class:on={lens === l.id} onclick={() => (lens = l.id)}>{l.label}</button>
      {/each}
    </div>
    <div class="right">
      <span class="live"><span class="ld" class:off={!monitor.connected}></span>{monitor.connected ? `Live · ${settings.v.intervalMs / 1000} s` : 'Offline'}</span>
      <span class="num timer" title="Time since min/max/avg were last reset">Session {elapsed}</span>
      <button class="btn" onclick={reset}>Reset min/max</button>
      <button class="btn" onclick={newCard} title="Build your own card from any sensors">+ New card</button>
    </div>
  </div>

  <NowPlaying />

  {#if lens === 'fps'}
    <section class="glass charts">
      <div><div class="ct">FPS · last 3 minutes</div>
        <Chart height={150} series={[{ label: 'FPS', color: 'var(--cyan)', data: s(k.fps) }, { label: '1% low', color: 'var(--yellow)', data: s(k.low1), dashed: true }]} /></div>
      <div><div class="ct">Frametime (ms) · average and worst per second</div>
        <Chart height={150} unit="" series={[{ label: 'Frametime', color: 'var(--cyan)', data: s(k.frametime) }, { label: 'Worst frame', color: 'var(--red)', data: s(k.frametimeMax) }]} /></div>
    </section>
  {:else if lens === 'latency'}
    <section class="glass charts">
      <div><div class="ct">Frame latency (ms) · frametime and display latency</div>
        <Chart height={150} series={[{ label: 'Display latency', color: 'var(--purple)', data: s(k.latency) }, { label: 'Frametime', color: 'var(--cyan)', data: s(k.frametime) }]} /></div>
      <div><div class="ct">Network (ms) · ping {settings.v.pingHost} and jitter</div>
        <Chart height={150} min={0} series={[{ label: 'Ping', color: 'var(--green)', data: s(k.ping) }, { label: 'Jitter', color: 'var(--yellow)', data: s(k.jitter), dashed: true }]} /></div>
    </section>
  {/if}

  <div class="cols" bind:clientWidth={width} style="grid-template-columns: repeat({ncols}, minmax(0, 1fr))">
    {#each columns as col, ci}
      <div class="col" bind:this={colEls[ci]}>
        {#each col as p (p.id)}
          <div class="card" class:grab={canDrag} data-card={p.id} animate:flip={{ duration: 180 }}
            onpointerdown={(e) => grab(e, p.id)} role="listitem" aria-roledescription={canDrag ? 'draggable card' : undefined}>
            {#if drag?.id === p.id}
              <div class="slot" style="height:{drag.h}px"></div>
            {:else}
              <PanelCard panel={p} {types} showCores={lens === 'overview' || lens === 'clocks'} custom={cards.byId(p.id)} />
            {/if}
          </div>
        {/each}
      </div>
    {/each}
  </div>
  {#if drag && dragPanel}
    <div class="ghost" style="left:{drag.x - drag.offX}px; top:{drag.y - drag.offY}px; width:{drag.w}px">
      <PanelCard panel={dragPanel} {types} showCores={true} custom={cards.byId(dragPanel.id)} />
    </div>
  {/if}
  <SensorPicker />
</div>

<style>
  .overview { display: flex; flex-direction: column; gap: 14px; }
  .overview.picking { margin-right: 344px; }
  @media (max-width: 900px) { .overview.picking { margin-right: 0; } }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
  .hello { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
  h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
  .status { font-size: 13px; color: var(--dim); }
  .seg { display: flex; flex-wrap: nowrap; max-width: 100%; overflow-x: auto; gap: 2px; padding: 3px; border-radius: 11px; box-shadow: none; }
  .seg button { border: 0; background: transparent; color: var(--dim); font-size: 13px; font-weight: 500; min-height: 32px; padding: 0 clamp(7px, 1.1vw, 13px); border-radius: 9px; white-space: nowrap; cursor: pointer; }
  .seg button:hover { color: var(--text); }
  .seg button.on { background: rgba(255, 255, 255, 0.16); color: #fff; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25); }
  .right { display: flex; align-items: center; gap: 10px; font-size: 12px; }
  .live { display: flex; align-items: center; gap: 6px; }
  .ld { width: 7px; height: 7px; border-radius: 50%; background: var(--green); box-shadow: 0 0 8px var(--green); }
  .ld.off { background: var(--red); box-shadow: 0 0 8px var(--red); }
  .timer { padding: 6px 10px; border-radius: 8px; background: rgba(255, 255, 255, 0.08); }
  .charts { border-radius: 18px; padding: 14px 18px; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(380px, 100%), 1fr)); gap: 18px; }
  .charts > div { min-width: 0; }
  .ct { font-size: 13px; font-weight: 600; margin-bottom: 8px; }
  .cols { display: grid; gap: 14px; align-items: start; }
  .col { display: flex; flex-direction: column; gap: 14px; min-width: 0; position: relative; min-height: 120px; }
  .card { min-width: 0; }
  .card.grab :global(.panel) { cursor: grab; }
  :global(.dragging), :global(.dragging *) { cursor: grabbing !important; }
  .slot { border-radius: 18px; border: 1.5px dashed rgba(255, 255, 255, 0.22); background: rgba(255, 255, 255, 0.025); }
  .ghost { position: fixed; z-index: 50; pointer-events: none; transform: scale(1.015); border-radius: 18px;
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.28), 0 24px 60px rgba(0, 0, 0, 0.8); background: #000; }
</style>
