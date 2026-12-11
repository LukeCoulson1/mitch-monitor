<script lang="ts">
  import type { Panel, Row } from '../curate.ts';
  import { monitor } from '../store.svelte.ts';
  import { settings } from '../settings.svelte.ts';
  import { num, withUnit, unitLabel } from '../format.ts';
  import { toneColor, valueColor, ringColor } from '../colors.ts';
  import Ring from './Ring.svelte';

  let { panel, types = null, showCores = true }: { panel: Panel; types?: string[] | null; showCores?: boolean } = $props();

  const T = $derived(settings.v.tempUnit);

  /** Hide rows that never produced a real reading (unconnected headers, -40 °C inputs, 0 rpm fans). */
  function shown(r: Row): boolean {
    if (types && !types.includes(r.sensor.type)) return false;
    if (settings.v.overrides[r.id] === true) return true;
    const st = monitor.stats[r.id];
    if (!st) return false;
    if ((r.sensor.type === 'Fan' || r.sensor.type === 'Throughput') && st.max === 0) return false;
    return true;
  }

  const groups = $derived(panel.groups.map((g) => ({ ...g, rows: g.rows.filter(shown) })).filter((g) => g.rows.length));

  const ring = $derived.by(() => {
    const r = panel.ring;
    if (!r) return null;
    const t = monitor.value(r.temp);
    const l = monitor.value(r.load);
    const tInfo = monitor.info(r.temp);
    return {
      t, l,
      pct: t == null ? 0 : t / r.limit,
      label: t == null ? '–' : `${Math.round(T === 'F' ? t * 9 / 5 + 32 : t)}°`,
      tempName: tInfo ? monitor.layout?.labels[r.temp!] : '',
      stats: r.stats.map((s) => {
        const info = monitor.info(s.id);
        const v = monitor.value(s.id);
        return { label: s.label, v: info ? num(info.s, v, T) : '–', u: info ? unitLabel(info.s, T, v) : '' };
      }),
    };
  });

  const cores = $derived.by(() => {
    if (!showCores || !panel.cores?.length) return [];
    const maxes = panel.cores.map((c) => monitor.stats[c.clock ?? '']?.max ?? 0);
    const order = [...maxes].map((m, i) => [m, i]).sort((a, b) => b[0] - a[0]);
    const rank = new Array(maxes.length);
    order.forEach(([, i], k) => (rank[i] = k + 1));
    const top = Math.max(...maxes);
    return panel.cores.map((c, i) => ({
      label: c.label,
      clock: monitor.value(c.clock),
      temp: monitor.value(c.temp),
      rank: rank[i],
      best: top > 0 && maxes[i] >= top - 1,
    }));
  });
  const compactCores = $derived(cores.length > 8);
  const f0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
</script>

<section class="glass panel">
  {#if ring}
    <header class="ringhead">
      <Ring size={64} outer={ring.pct} inner={(ring.l ?? 0) / 100} outerColor={ringColor(ring.pct)} label={ring.label}
        aria="{panel.title}: {ring.tempName} {ring.label}, load {Math.round(ring.l ?? 0)} percent" />
      <div class="ringinfo">
        <h3>{panel.title}</h3>
        <div class="stats">
          {#each ring.stats as s}
            <div><div class="lbl">{s.label}</div><div class="num big">{s.v}<span class="unit"> {s.u}</span></div></div>
          {/each}
        </div>
      </div>
    </header>
  {:else}
    <header class="plainhead"><h3>{panel.title}</h3>{#if panel.sub}<span class="lbl sub" title={panel.sub}>{panel.sub}</span>{/if}</header>
  {/if}

  {#if cores.length}
    <div class="cores" class:compact={compactCores}>
      {#each cores as c}
        <div class="core" class:best={c.best} title="Rank #{c.rank} by highest clock this session">
          <div class="lbl cl"><span>{c.label}</span><span>#{c.rank}</span></div>
          <div class="num cv">{c.clock == null ? '–' : f0.format(c.clock)}{#if !compactCores}<span class="unit"> MHz</span>{/if}</div>
          {#if !compactCores && c.temp != null}<div class="lbl">{num({ type: 'Temperature', unit: '°C' }, c.temp, T)} {T === 'F' ? '°F' : '°C'}</div>{/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if groups.length}
    <div class="row head"><span></span><span>Now</span><span>Min</span><span>Max</span><span>Avg</span></div>
  {/if}
  {#each groups as g}
    <div class="group">
      <div class="gname" style="color:{toneColor[g.tone]}">{g.name}</div>
      {#each g.rows as r (r.id)}
        {@const v = monitor.value(r.id)}
        {@const st = monitor.stats[r.id]}
        <div class="row">
          <span class="name" title={r.sensor.name}>{r.label}</span>
          <span class="num" style="color:{valueColor(r.id, v)}">{withUnit(r.sensor, v, T)}</span>
          <span class="dim">{num(r.sensor, st?.min, T)}</span>
          <span class="dim">{num(r.sensor, st?.max, T)}</span>
          <span class="dim">{num(r.sensor, st ? st.sum / st.n : null, T)}</span>
        </div>
      {/each}
    </div>
  {/each}
</section>

<style>
  .panel { border-radius: 18px; padding: 14px 16px 12px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  h3 { margin: 0; font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
  .ringhead { display: flex; align-items: center; gap: 14px; }
  .ringinfo { flex: 1; min-width: 0; }
  .stats { display: flex; gap: 16px; margin-top: 4px; flex-wrap: wrap; }
  .big { font-size: 17px; }
  .unit { font-size: 11px; color: var(--dim); font-weight: 500; }
  .plainhead { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
  .sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 65%; text-align: right; }
  .cores { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
  .cores.compact { grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 4px; }
  .core { border-radius: 10px; padding: 6px 8px; background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.06); min-width: 0; }
  .compact .core { padding: 4px 6px; border-radius: 8px; }
  .core.best { background: rgba(255, 214, 10, 0.12); border-color: rgba(255, 214, 10, 0.35); }
  .cl { display: flex; justify-content: space-between; }
  .cv { font-size: 14px; }
  .compact .cv { font-size: 12px; }
  .row { display: grid; grid-template-columns: minmax(0, 1fr) 82px 52px 52px 52px; gap: 4px; align-items: baseline; padding: var(--row-pad) 0; border-top: 1px solid var(--line); font-size: 13px; }
  .row > span:not(:first-child) { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .row.head { border-top: 0; padding: 0; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--dim); font-weight: 500; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gname { font-size: 11px; font-weight: 600; margin: 2px 0; letter-spacing: 0.02em; }
</style>
