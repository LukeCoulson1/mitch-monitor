<script lang="ts">
  // The full list: every sensor, Now/Min/Max/Avg, and an eye to put it on the Overview.
  import { monitor } from '../store.svelte.ts';
  import { settings } from '../settings.svelte.ts';
  import { defaultVisible, prettyLabel } from '../curate.ts';
  import { num, withUnit } from '../format.ts';
  import { valueColor } from '../colors.ts';
  import type { HardwareInfo, SensorInfo } from '../types.ts';

  let query = $state('');
  let collapsed = $state<Record<string, boolean>>({});
  const T = $derived(settings.v.tempUnit);

  const isCollapsed = (h: HardwareInfo) => collapsed[h.id] ?? (h.kind === 'Network' || h.kind === 'Game');

  const list = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return monitor.inventory
      .map((h) => ({
        h,
        sensors: h.sensors.filter((s) => !q || s.name.toLowerCase().includes(q) || h.name.toLowerCase().includes(q) || s.type.toLowerCase().includes(q)),
      }))
      .filter((x) => x.sensors.length);
  });

  function visible(h: HardwareInfo, s: SensorInfo) {
    return settings.v.overrides[s.id] ?? defaultVisible(h, s);
  }
  function toggle(h: HardwareInfo, s: SensorInfo) {
    const next = !visible(h, s);
    settings.update((v) => {
      if (next === defaultVisible(h, s)) delete v.overrides[s.id];
      else v.overrides[s.id] = next;
    });
    monitor.relayout();
  }
  function resetOverrides() {
    settings.update((v) => (v.overrides = {}));
    monitor.relayout();
  }
  const total = $derived(monitor.inventory.reduce((n, h) => n + h.sensors.length, 0));
  const shown = $derived(Object.keys(settings.v.overrides).length);
</script>

<div class="page">
  <div class="top">
    <div>
      <h1>All sensors</h1>
      <span class="dim">{total} sensors from {monitor.inventory.length} devices. Tap the eye to show or hide a sensor on the Overview.</span>
    </div>
    <div class="tools">
      <input type="search" placeholder="Search sensors" bind:value={query} aria-label="Search sensors" />
      {#if shown}<button class="btn" onclick={resetOverrides}>Reset {shown} custom choice{shown > 1 ? 's' : ''}</button>{/if}
    </div>
  </div>

  <div class="glass table">
    <div class="row head"><span></span><span>Sensor</span><span>Now</span><span>Min</span><span>Max</span><span>Avg</span></div>
    {#each list as { h, sensors } (h.id)}
      <button class="hw" onclick={() => (collapsed[h.id] = !isCollapsed(h))} aria-expanded={!isCollapsed(h) || !!query}>
        <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate({isCollapsed(h) && !query ? 0 : 90}deg)"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.5" /></svg>
        <span class="hwname">{h.name}</span><span class="lbl">{h.kind} · {h.sensors.length}</span>
      </button>
      {#if !isCollapsed(h) || query}
        {#each sensors as s (s.id)}
          {@const v = monitor.values[s.id] ?? null}
          {@const st = monitor.stats[s.id]}
          {@const on = visible(h, s)}
          <div class="row">
            <button class="eye" class:on onclick={() => toggle(h, s)} aria-pressed={on} aria-label="{on ? 'Hide' : 'Show'} {s.name} on Overview" title={on ? 'On Overview' : 'Hidden from Overview'}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                {#if on}<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
                {:else}<path d="M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.9 9.9 0 0 0 5.4-1.6" />{/if}
              </svg>
            </button>
            <span class="name" title="{s.name} · {s.type}">{prettyLabel(h, s)}{#if prettyLabel(h, s) !== s.name}<span class="raw"> {s.name}</span>{/if}</span>
            <span class="num" style="color:{valueColor(s.id, v)}">{withUnit(s, v, T)}</span>
            <span class="dim">{num(s, st?.min, T)}</span>
            <span class="dim">{num(s, st?.max, T)}</span>
            <span class="dim">{num(s, st ? st.sum / st.n : null, T)}</span>
          </div>
        {/each}
      {/if}
    {/each}
  </div>
</div>

<style>
  .page { display: flex; flex-direction: column; gap: 14px; }
  .top { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
  h1 { margin: 0 0 4px; font-size: 22px; letter-spacing: -0.02em; }
  .dim { color: var(--dim); font-size: 13px; }
  .tools { display: flex; gap: 8px; align-items: center; }
  input[type='search'] { width: 260px; }
  .table { border-radius: 18px; padding: 8px 16px 12px; }
  .row { display: grid; grid-template-columns: 30px minmax(0, 1fr) 120px 80px 80px 80px; gap: 6px; align-items: center; padding: var(--row-pad) 0; border-top: 1px solid var(--line); font-size: 13px; }
  .row > span:nth-child(n + 3) { text-align: right; font-variant-numeric: tabular-nums; }
  .row.head { border-top: 0; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--dim); font-weight: 500; }
  .hw { display: flex; align-items: center; gap: 8px; width: 100%; padding: 10px 0 6px; border: 0; background: none; cursor: pointer; text-align: left; border-top: 1px solid rgba(255, 255, 255, 0.12); }
  .hw svg { transition: transform 0.15s; color: var(--dim); }
  .hwname { font-weight: 600; font-size: 14px; }
  .eye { border: 0; background: none; color: var(--faint); cursor: pointer; padding: 2px; border-radius: 6px; display: flex; }
  .eye.on { color: var(--cyan); }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .raw { color: var(--faint); font-size: 11px; margin-left: 6px; }
</style>
