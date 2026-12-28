<script lang="ts">
  import { compareGroups, delta, caveats, rigOf, type CompareRow } from '../compare.ts';
  import type { SessionData } from '../sessions.svelte.ts';
  import { settings } from '../settings.svelte.ts';
  import { longDuration } from '../format.ts';

  // a is the earlier session, b the later one, so changes read "before → after"
  let { a, b, onback }: { a: SessionData; b: SessionData; onback: () => void } = $props();

  const F = $derived(settings.v.tempUnit === 'F');
  const conv = (r: CompareRow): CompareRow => (r.temp && F ? { ...r, a: r.a == null ? null : r.a * 9 / 5 + 32, b: r.b == null ? null : r.b * 9 / 5 + 32 } : r);
  const groups = $derived(compareGroups(a, b).map((g) => ({ ...g, rows: g.rows.map(conv).filter((r) => r.a != null || r.b != null) })).filter((g) => g.rows.length));
  const notes = $derived(caveats(a, b));
  const sameRig = $derived(rigOf(a) === rigOf(b));

  const fmt = (r: CompareRow, x: number | null) =>
    x == null ? '–' : `${x.toLocaleString('en-US', { maximumFractionDigits: r.digits, minimumFractionDigits: r.digits })}${r.temp ? ` °${F ? 'F' : 'C'}` : r.unit ? ' ' + r.unit : ''}`;
  const date = (t: number) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const play = (d: SessionData) => longDuration(d.summary.playMs ?? d.summary.end - d.summary.start);
</script>

<div class="page">
  <div class="top">
    <div>
      <div class="lbl kicker">Compare sessions</div>
      <h1>{a.summary.game === b.summary.game ? a.summary.game : `${a.summary.game} vs ${b.summary.game}`}</h1>
      <p class="sub">{sameRig ? `Same setup: ${rigOf(a)}` : `${rigOf(a)} → ${rigOf(b)}`}</p>
    </div>
    <button class="btn" onclick={onback}>All sessions</button>
  </div>

  <div class="heads">
    {#each [a, b] as d, i}
      <section class="glass head" class:b={i === 1}>
        <div class="tag">{i === 0 ? 'A · earlier' : 'B · later'}</div>
        <div class="game">{d.summary.game}</div>
        <div class="dim">{date(d.summary.start)} · {play(d)} of gameplay</div>
        <div class="rig">{rigOf(d)}</div>
      </section>
    {/each}
  </div>

  {#if notes.length}
    <section class="glass notes">{#each notes as n}<p>{n}</p>{/each}</section>
  {/if}

  <section class="glass table">
    <div class="tr th"><span></span><span class="ca">A</span><span class="cb">B</span><span>Change</span></div>
    {#each groups as g}
      <div class="gname">{g.name}</div>
      {#each g.rows as r}
        {@const dl = delta(r)}
        <div class="tr">
          <span class="ml">{r.label}</span>
          <span class="num">{fmt(r, r.a)}</span>
          <span class="num">{fmt(r, r.b)}</span>
          <span class="num" class:good={dl?.good === true} class:bad={dl?.good === false}>{dl?.text ?? '–'}</span>
        </div>
      {/each}
    {/each}
  </section>
  <p class="hint">Green is better and red is worse. Power, clocks, load and GPU-bound time aren't marked either way. FPS counts gameplay only, the same as in each recap.</p>
</div>

<style>
  .page { display: flex; flex-direction: column; gap: 14px; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  h1 { margin: 2px 0 4px; font-size: 22px; letter-spacing: -0.02em; }
  .kicker { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--faint); }
  .sub { margin: 0; color: var(--dim); font-size: 13px; }
  .heads { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .head { border-radius: 18px; padding: 14px 16px; display: flex; flex-direction: column; gap: 4px; border-left: 3px solid var(--cyan); }
  .head.b { border-left-color: var(--purple); }
  .tag { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--faint); }
  .game { font-size: 16px; font-weight: 600; }
  .dim { color: var(--dim); font-size: 12px; }
  .rig { font-size: 13px; }
  .notes { border-radius: 14px; padding: 10px 16px; font-size: 13px; color: var(--yellow); }
  .notes p { margin: 4px 0; }
  .table { border-radius: 18px; padding: 10px 18px 14px; }
  .tr { display: grid; grid-template-columns: minmax(160px, 1.4fr) 1fr 1fr 0.8fr; gap: 10px; align-items: center; min-height: 30px; border-top: 1px solid var(--line); font-size: 14px; }
  .tr > span:not(.ml) { text-align: right; }
  .th { border-top: 0; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--faint); }
  .ca { color: var(--cyan) !important; }
  .cb { color: var(--purple) !important; }
  .gname { margin-top: 12px; font-size: 12px; font-weight: 600; color: var(--dim); }
  .good { color: var(--green); }
  .bad { color: var(--red); }
  .hint { margin: 0; font-size: 12px; color: var(--faint); }
  @media (max-width: 700px) { .heads { grid-template-columns: 1fr; } }
</style>
