<script lang="ts">
  import { setIncluded, type SessionData } from '../sessions.svelte.ts';
  import { settings } from '../settings.svelte.ts';
  import { longDuration } from '../format.ts';
  import { segments, countedByDefault, PHASE_LABEL, type Phase } from '../gameplay.ts';
  import Chart from './Chart.svelte';

  let { data, onback, onchange, oncompare, onsave, notice }: { data: SessionData; onback: () => void; onchange?: (d: SessionData) => void; oncompare?: () => void; onsave?: () => void; notice?: string } = $props();

  // ---------- gameplay vs menus ----------
  const gp = $derived(data.gameplay);
  const segs = $derived(gp ? segments(gp.phase, gp.include, gp.ms) : []);
  const totalMs = $derived(gp ? gp.ms.reduce((a, b) => a + b, 0) : 0);
  const leftOut = $derived(gp ? totalMs - (data.summary.playMs ?? totalMs) : 0);
  const PHASE_COLOR: Record<Phase, string> = { p: 'var(--cyan)', q: 'rgba(255,214,10,.75)', m: 'rgba(255,255,255,.34)', l: 'rgba(255,255,255,.16)', a: 'rgba(255,255,255,.10)' };
  const bands = $derived(segs.filter((g) => !g.on).map((g) => ({ from: g.from, to: g.to, color: 'rgba(255,255,255,.05)' })));
  const edited = $derived(!!gp && [...gp.phase].some((p, i) => countedByDefault(p) !== (gp.include[i] === '1')));
  const maybeLobby = $derived(segs.filter((g) => g.phase === 'q' && g.on).reduce((a, g) => a + g.ms, 0));
  let busy = $state(false);
  async function toggle(from: number, to: number, on: boolean) {
    if (busy) return;
    busy = true;
    try { onchange?.(await setIncluded(data, from, to, on)); } finally { busy = false; }
  }
  async function resetDetection() {
    if (!gp || busy) return;
    busy = true;
    try {
      let d = data;
      for (const g of segs) {
        const want = countedByDefault(g.phase);
        if (g.on !== want) d = await setIncluded(d, g.from, g.to, want);
      }
      onchange?.(d);
    } finally { busy = false; }
  }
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
  const stutterFrames = $derived((data.series.fps ?? []).map((f, i) =>
    (f != null && f < (s.avgFps ?? 0) * 0.6 && (!gp || gp.include[i] === '1') ? f : null)));

  const kpis = $derived([
    ...(gp ? [{ l: 'Gameplay', v: longDuration(s.playMs ?? 0), c: 'var(--cyan)' }] : []),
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
    <span class="topbtns">
      {#if onsave}<button class="btn" onclick={onsave}>Save to file…</button>{/if}
      {#if oncompare}<button class="btn" onclick={oncompare}>Compare with…</button>{/if}
      <button class="btn" onclick={onback}>All sessions</button>
    </span>
  </div>
  {#if notice}<div class="glass notice">{notice}</div>{/if}

  <section class="glass kpis">
    {#each kpis as k}<div><div class="lbl">{k.l}</div><div class="num kv" style="color:{k.c}">{k.v}</div></div>{/each}
  </section>

  <section class="glass chart">
    <div class="ct">FPS across the session</div>
    {#if gp}
      <p class="gpnote">
        {#if leftOut > 0}FPS, lows and averages count gameplay only. {longDuration(leftOut)} of menus, lobbies, loading and alt-tab time is left out (shaded).
        {:else}All of this session counted as gameplay.{/if}
        {#if maybeLobby > 0}<span class="maybe">{longDuration(maybeLobby)} looks like a lobby (yellow): its frame rate is clearly different from the rest. It's still counted, so click it to leave it out.</span>{/if}
        Click a stretch below to count it or leave it out.
        {#if edited}<button class="link" onclick={resetDetection} disabled={busy}>Back to automatic</button>{/if}
      </p>
    {/if}
    <Chart height={200} {xLabels} {bands} series={[
      { label: 'FPS', color: 'var(--cyan)', data: data.series.fps ?? [] },
      { label: 'Stutter', color: 'var(--red)', data: stutterFrames },
    ]} />
    {#if gp}
      <div class="timeline" role="group" aria-label="Session timeline: gameplay and left-out stretches">
        <span class="tlpad"></span>
        <div class="tl">
          {#each segs as g}
            <button class="seg" class:off={!g.on} style="flex:{g.to - g.from} 1 0; --c:{PHASE_COLOR[g.phase]}" disabled={busy}
              onclick={() => toggle(g.from, g.to, !g.on)}
              title="{PHASE_LABEL[g.phase]} · {longDuration(g.ms)} · {g.on ? 'counted. Click to leave it out' : 'left out. Click to count it as gameplay'}"
              aria-label="{PHASE_LABEL[g.phase]}, {longDuration(g.ms)}, {g.on ? 'counted' : 'left out'}" aria-pressed={g.on}></button>
          {/each}
        </div>
      </div>
      <div class="legend lbl">
        {#each (['p', 'q', 'm', 'l', 'a'] as Phase[]).filter((p) => gp.phase.includes(p)) as p}
          <span><i style="background:{PHASE_COLOR[p]}"></i>{PHASE_LABEL[p]}</span>
        {/each}
        <span><i class="hatch"></i>Left out of the stats</span>
      </div>
    {/if}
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
  .maybe { color: var(--yellow); }
  .gpnote { margin: -2px 0 10px; font-size: 12.5px; color: var(--dim); }
  .link { border: 0; background: none; color: var(--cyan); cursor: pointer; font: inherit; padding: 0 0 0 4px; }
  .timeline { display: flex; gap: 8px; margin-top: 8px; }
  .tlpad { min-width: 34px; }
  .tl { flex: 1; display: flex; gap: 2px; height: 16px; min-width: 0; }
  .seg { min-width: 3px; border: 0; padding: 0; border-radius: 4px; background: var(--c); cursor: pointer; opacity: 0.9; }
  .seg:hover { opacity: 1; box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.7); }
  .seg.off { background: repeating-linear-gradient(135deg, var(--c) 0 4px, transparent 4px 8px); box-shadow: inset 0 0 0 1px var(--c); }
  .legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 8px 0 0 42px; }
  .legend span { display: flex; align-items: center; gap: 6px; }
  .legend i { width: 12px; height: 8px; border-radius: 3px; display: inline-block; }
  .legend .hatch { background: repeating-linear-gradient(135deg, rgba(255,255,255,.5) 0 2px, transparent 2px 4px); box-shadow: inset 0 0 0 1px rgba(255,255,255,.4); }
  .vl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .topbtns { display: flex; gap: 8px; flex-shrink: 0; }
  .notice { border-radius: 14px; padding: 10px 16px; font-size: 13px; color: var(--dim); word-break: break-word; }
</style>
