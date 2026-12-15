<script lang="ts">
  // Multi-series line chart with a y axis, used for recaps and the FPS / Latency lenses.
  interface Series { label: string; color: string; data: (number | null)[]; dashed?: boolean }
  /** shaded stretches behind the lines, in data-point indices [from, to) */
  interface Band { from: number; to: number; color: string }
  let { series, height = 200, unit = '', xLabels = [], min, max, bands = [] }:
    { series: Series[]; height?: number; unit?: string; xLabels?: string[]; min?: number; max?: number; bands?: Band[] } = $props();
  const npts = $derived(Math.max(1, ...series.map((s) => s.data.length)));
  const bx = (i: number) => (npts > 1 ? (Math.min(i, npts - 1) / (npts - 1)) * 1000 : 0);

  const scale = $derived.by(() => {
    const all = series.flatMap((s) => s.data).filter((x): x is number => x != null && Number.isFinite(x));
    if (!all.length) return { lo: 0, hi: 1, ticks: [] as number[] };
    let lo = min ?? Math.min(...all), hi = max ?? Math.max(...all);
    if (hi - lo < 1e-9) { hi += 1; lo = Math.max(0, lo - 1); }
    const span = hi - lo;
    const step = niceStep(span / 4);
    lo = Math.floor(lo / step) * step;
    hi = Math.ceil(hi / step) * step;
    const ticks: number[] = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
    return { lo, hi, ticks };
  });

  function niceStep(x: number) {
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    const m = x / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  }

  function pathOf(d: (number | null)[]) {
    const n = d.length;
    let s = '', pen = false;
    d.forEach((x, i) => {
      if (x == null || !Number.isFinite(x)) { pen = false; return; }
      const px = n > 1 ? (i / (n - 1)) * 1000 : 0;
      const py = 200 - ((x - scale.lo) / (scale.hi - scale.lo)) * 200;
      s += `${pen ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`;
      pen = true;
    });
    return s;
  }
  const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1));
</script>

<div class="chart">
  <div class="axis" style="height:{height}px">
    {#each [...scale.ticks].reverse() as t}<span>{fmt(t)}{unit}</span>{/each}
  </div>
  <div class="plot">
    <svg viewBox="0 0 1000 200" preserveAspectRatio="none" style="width:100%;height:{height}px" role="img"
      aria-label={series.map((s) => s.label).join(', ')}>
      {#each bands as b}
        <rect x={bx(b.from)} width={Math.max(2, bx(b.to) - bx(b.from))} y="0" height="200" fill={b.color} />
      {/each}
      {#each scale.ticks as t}
        {@const y = 200 - ((t - scale.lo) / (scale.hi - scale.lo)) * 200}
        <line x1="0" x2="1000" y1={y} y2={y} stroke="rgba(255,255,255,.07)" vector-effect="non-scaling-stroke" />
      {/each}
      {#each series as s}
        <path d={pathOf(s.data)} fill="none" stroke={s.color} stroke-width="1.8" vector-effect="non-scaling-stroke"
          stroke-dasharray={s.dashed ? '6 5' : undefined} stroke-linejoin="round" />
      {/each}
    </svg>
    {#if xLabels.length}
      <div class="x lbl">{#each xLabels as l}<span>{l}</span>{/each}</div>
    {/if}
  </div>
</div>

<style>
  .chart { display: flex; gap: 8px; }
  .axis { display: flex; flex-direction: column; justify-content: space-between; font-size: 10px; color: var(--faint); text-align: right; min-width: 34px; font-variant-numeric: tabular-nums; }
  .plot { flex: 1; min-width: 0; }
  .x { display: flex; justify-content: space-between; margin-top: 4px; }
</style>
