<script lang="ts">
  import type { SessionData } from '../sessions.svelte.ts';
  import { settings } from '../settings.svelte.ts';
  import { longDuration } from '../format.ts';
  import Chart from './Chart.svelte';

  let { data, onback }: { data: SessionData; onback: () => void } = $props();
  const s = $derived(data.summary);
  const st = $derived(data.stats);
  const T = $derived(settings.v.tempUnit);
  const temp = (x: number | undefined | null) => (x == null ? '–' : `${(T === 'F' ? x * 9 / 5 + 32 : x).toFixed(1)} °${T}`);
  const n = (x: number | undefined | null, d = 0, u = '') => (x == null ? '–' : `${x.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d })}${u ? ' ' + u : ''}`);
  const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const xLabels = $derived.by(() => {
    const a = s.start, b = s.end;
    return [0, 0.25, 0.5, 0.75, 1].map((f) => time(a + (b - a) * f));
  });
  const stutterFrames = $derived((data.series.fps ?? []).map((f) => (f != null && f < (s.avgFps ?? 0) * 0.6 ? f : null)));

  const kpis = $derived([
    { l: 'Average FPS', v: n(s.avgFps), c: '#fff' },
    { l: '1% low', v: n(s.low1), c: 'var(--yellow)' },
    { l: '0.1% low', v: n(s.low01), c: 'var(--yellow)' },
    { l: 'Avg frametime', v: n(st.frametime?.avg, 1, 'ms'), c: '#fff' },
    { l: 'Display latency', v: n(st.latency?.avg, 0, 'ms'), c: '#fff' },
    { l: 'Ping', v: n(data.health.pingAvg, 0, 'ms'), c: 'var(--green)' },
  ]);

  const cards = $derived([
    { t: s.cpuName, sub: 'CPU', rows: [
      ['Temperature peak / avg', `${temp(st.cpuTemp?.max)} / ${temp(st.cpuTemp?.avg)}`],
      ['Clock average', n(st.cpuClock?.avg, 0, 'MHz')],
      ['Power avg / peak', `${n(st.cpuPower?.avg, 0)} / ${n(st.cpuPower?.max, 0, 'W')}`],
      ['Vcore min / max', `${n(st.cpuVcore?.min, 3)} / ${n(st.cpuVcore?.max, 3, 'V')}`],
      ['Load average', n(st.cpuLoad?.avg, 0, '%')],
    ] },
    { t: s.gpuName, sub: 'GPU', rows: [
      ['Hot spot peak / avg', `${temp(st.gpuHot?.max)} / ${temp(st.gpuHot?.avg)}`],
      ['GPU / memory peak', `${temp(st.gpuTemp?.max)} / ${temp(st.gpuMem?.max)}`],
      ['Power average', n(st.gpuPower?.avg, 0, 'W')],
      ['Clock average', n(st.gpuClock?.avg, 0, 'MHz')],
      ['GPU-bound', data.health.gpuBoundPct == null ? '–' : `${Math.round(data.health.gpuBoundPct)}% of session`],
    ] },
    { t: 'Health check', sub: 'System', rows: [
      ['Time within 10° of a limit', data.health.nearLimitSec ? `${longDuration(data.health.nearLimitSec * 1000)} (${data.health.nearLimitWhat})` : 'none'],
      ['WHEA hardware errors', data.health.wheaDelta == null ? '–' : String(data.health.wheaDelta)],
      ['Stutters (frame > 50 ms)', n(s.stutters)],
      ['Ping min / max', `${n(st.ping?.min)} / ${n(st.ping?.max, 0, 'ms')}`],
      ['Worst FPS second', n(st.fps?.min)],
    ] },
  ]);
</script>

<div class="page">
  <div class="top">
    <div>
      <div class="lbl kicker">Session recap · {new Date(s.start).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} {time(s.start)} – {time(s.end)}</div>
      <h1>{s.game} · {longDuration(s.end - s.start)}</h1>
      <p class="verdict">{s.verdict}</p>
    </div>
    <button class="btn" onclick={onback}>All sessions</button>
  </div>

  <section class="glass kpis">
    {#each kpis as k}<div><div class="lbl">{k.l}</div><div class="num kv" style="color:{k.c}">{k.v}</div></div>{/each}
  </section>

  <section class="glass chart">
    <div class="ct">FPS across the session</div>
    <Chart height={200} {xLabels} series={[
      { label: 'FPS', color: 'var(--cyan)', data: data.series.fps ?? [] },
      { label: 'Stutter', color: 'var(--red)', data: stutterFrames },
    ]} />
  </section>

  <section class="glass chart two">
    <div><div class="ct">Temperatures (°C)</div>
      <Chart height={140} series={[
        { label: 'CPU', color: 'var(--yellow)', data: data.series.cpuTemp ?? [] },
        { label: 'GPU hot spot', color: 'var(--orange)', data: data.series.gpuHot ?? [] },
        { label: 'GPU', color: 'var(--cyan)', data: data.series.gpuTemp ?? [], dashed: true },
      ]} /></div>
    <div><div class="ct">Power (W)</div>
      <Chart height={140} series={[
        { label: 'CPU', color: 'var(--yellow)', data: data.series.cpuPower ?? [] },
        { label: 'GPU', color: 'var(--orange)', data: data.series.gpuPower ?? [] },
      ]} /></div>
  </section>

  <div class="cards">
    {#each cards as c}
      <section class="glass card">
        <div class="ch"><div class="cht">{c.t}</div><div class="lbl">{c.sub}</div></div>
        {#each c.rows as [l, v]}<div class="cr"><span class="dim">{l}</span><span class="num">{v}</span></div>{/each}
      </section>
    {/each}
    {#if data.voltages.length}
      <section class="glass card">
        <div class="ch"><div class="cht">Voltages</div><div class="lbl">min / max this session</div></div>
        {#each data.voltages.slice(0, 10) as v}<div class="cr"><span class="dim vl" title={v.label}>{v.label}</span><span class="num">{v.min.toFixed(3)} / {v.max.toFixed(3)} V</span></div>{/each}
      </section>
    {/if}
  </div>
</div>

<style>
  .page { display: flex; flex-direction: column; gap: 14px; }
  .top { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
  .kicker { text-transform: uppercase; letter-spacing: 0.08em; }
  h1 { margin: 6px 0 0; font-size: 28px; letter-spacing: -0.03em; }
  .verdict { margin: 6px 0 0; color: var(--dim); font-size: 14px; }
  .kpis { border-radius: 18px; padding: 16px 20px; display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 14px; }
  .kv { font-size: 28px; }
  .chart { border-radius: 18px; padding: 16px 20px 12px; }
  .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 18px; }
  .ct { font-size: 14px; font-weight: 600; margin-bottom: 8px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
  .card { border-radius: 18px; padding: 14px 18px; display: flex; flex-direction: column; gap: 8px; }
  .ch { display: flex; justify-content: space-between; align-items: baseline; }
  .cht { font-size: 15px; font-weight: 600; }
  .cr { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; padding-bottom: 7px; border-bottom: 1px solid var(--line); }
  .dim { color: var(--dim); }
  .vl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
