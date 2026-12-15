<script lang="ts">
  import type { Panel, Row } from '../curate.ts';
  import { monitor } from '../store.svelte.ts';
  import { settings } from '../settings.svelte.ts';
  import { num, withUnit, unitLabel } from '../format.ts';
  import { toneColor, valueColor, ringColor } from '../colors.ts';
  import Ring from './Ring.svelte';
  import { cards } from '../customcards.svelte.ts';
  import type { CustomCard } from '../settings.svelte.ts';

  let { panel, types = null, showCores = true, custom }: { panel: Panel; types?: string[] | null; showCores?: boolean; custom?: CustomCard } = $props();

  // ---------- custom cards ----------
  const editing = $derived(!!custom && cards.editing === custom.id);
  /** while any card is being edited, sensors on every card can be dragged into it */
  const rowsDrag = $derived(cards.editing != null);
  const dropAt = $derived.by(() => {
    const o = cards.drag?.over;
    return custom && o && typeof o === 'object' && o.card === custom.id ? o.idx : -1;
  });
  /** the row being dragged out of this card stays in place, dimmed; drop positions count the other rows */
  const lifted = $derived(custom && cards.drag?.from === custom.id ? cards.drag.sensor : null);
  const slot = (rows: Row[], i: number) => (lifted ? rows.slice(0, i).filter((r) => r.id !== lifted).length : i);
  const others = (rows: Row[]) => (lifted ? rows.filter((r) => r.id !== lifted).length : rows.length);
  let renaming = $state<string | null>(null);
  function grabRow(e: PointerEvent, r: Row) {
    if (rowsDrag && renaming !== r.id) cards.grab(e, r.id, custom?.id ?? null, r.label);
  }
  function finishRename(r: Row, value: string) {
    if (custom) cards.renameRow(custom.id, r.id, value === cards.label({ ...custom, names: {} }, r.id) ? '' : value);
    renaming = null;
  }
  function focusSelect(el: HTMLInputElement) {
    el.focus();
    el.select();
  }

  const T = $derived(settings.v.tempUnit);

  /** Hide rows that never produced a real reading (unconnected headers, -40 °C inputs, 0 rpm fans). */
  function shown(r: Row): boolean {
    if (types && !types.includes(r.sensor.type)) return false;
    if (custom) return true;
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

<section class="glass panel" class:custom={!!custom} class:editing class:target={dropAt >= 0} data-custom={custom?.id}>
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
  {:else if custom}
    <header class="plainhead">
      {#if editing}
        <input type="text" class="title" value={custom.title} aria-label="Card name" maxlength="40"
          onchange={(e) => cards.rename(custom.id, (e.currentTarget as HTMLInputElement).value)}
          onkeydown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }} />
        <span class="tools">
          <button class="icon danger" title="Delete this card" aria-label="Delete card {custom.title}" onclick={() => cards.remove(custom.id)}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
          </button>
          <button class="btn small" onclick={() => (cards.editing = null)}>Done</button>
        </span>
      {:else}
        <h3>{panel.title}</h3>
        <button class="icon edit" title="Edit card" aria-label="Edit card {custom.title}" onclick={() => (cards.editing = custom.id)}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg>
        </button>
      {/if}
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
      {#if g.name}<div class="gname" style="color:{toneColor[g.tone]}">{g.name}</div>{/if}
      {#each g.rows as r, i (r.id)}
        {@const v = monitor.value(r.id)}
        {@const st = monitor.stats[r.id]}
        {#if dropAt >= 0 && r.id !== lifted && dropAt === slot(g.rows, i)}<div class="ins"></div>{/if}
        <div class="row" class:dr={rowsDrag} class:lifted={r.id === lifted} data-row={r.id} onpointerdown={(e) => grabRow(e, r)} role="listitem">
          {#if renaming === r.id && custom}
            <input type="text" class="rename" value={r.label} aria-label="Sensor label" maxlength="40" use:focusSelect
              onblur={(e) => finishRename(r, (e.currentTarget as HTMLInputElement).value)}
              onkeydown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); if (e.key === 'Escape') renaming = null; }} />
          {:else}
            <span class="name" title={editing ? 'Double-click to rename' : `${monitor.info(r.id)?.hw.name ?? ''} · ${r.sensor.name}`}
              ondblclick={() => { if (editing) renaming = r.id; }} role="presentation">{#if editing}<button class="x" title="Remove from card" aria-label="Remove {r.label}" onclick={() => cards.removeRow(custom!.id, r.id)}>×</button>{/if}{r.label}</span>
          {/if}
          <span class="num" style="color:{valueColor(r.id, v)}">{withUnit(r.sensor, v, T)}</span>
          <span class="dim">{num(r.sensor, st?.min, T)}</span>
          <span class="dim">{num(r.sensor, st?.max, T)}</span>
          <span class="dim">{num(r.sensor, st ? st.sum / st.n : null, T)}</span>
        </div>
      {/each}
      {#if dropAt >= others(g.rows)}<div class="ins"></div>{/if}
    </div>
  {/each}
  {#if custom && !groups.length}
    <div class="empty" class:on={dropAt >= 0}>
      {#if editing}Drag sensors here from the list, or from any card.{:else}Empty card. <button class="link" onclick={() => (cards.editing = custom.id)}>Add sensors</button>{/if}
    </div>
  {/if}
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
  .custom.editing { box-shadow: 0 0 0 1.5px rgba(100, 210, 255, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.16); }
  .custom.target { box-shadow: 0 0 0 2px var(--cyan), inset 0 1px 0 rgba(255, 255, 255, 0.16); }
  .plainhead .tools { display: flex; align-items: center; gap: 6px; }
  .icon { border: 0; background: none; color: var(--faint); cursor: pointer; padding: 3px; border-radius: 6px; display: flex; }
  .icon:hover { color: var(--text); background: rgba(255, 255, 255, 0.08); }
  .icon.danger:hover { color: var(--red); }
  .icon.edit { opacity: 0; transition: opacity 0.15s; align-self: center; }
  .panel:hover .icon.edit, .icon.edit:focus-visible { opacity: 1; }
  .btn.small { min-height: 26px; padding: 0 10px; font-size: 12px; }
  input.title { flex: 1; min-width: 0; font-size: 15px; font-weight: 600; padding: 3px 8px; }
  input.rename { font-size: 13px; padding: 1px 6px; min-width: 0; }
  .row.dr { cursor: grab; }
  .row.lifted { opacity: 0.3; }
  .row.dr:hover { background: rgba(255, 255, 255, 0.04); }
  .x { border: 0; background: rgba(255, 255, 255, 0.08); color: var(--dim); border-radius: 50%; width: 16px; height: 16px; line-height: 14px; padding: 0; margin-right: 6px; cursor: pointer; font-size: 13px; vertical-align: 1px; }
  .x:hover { background: var(--red); color: #fff; }
  .ins { height: 2px; border-radius: 1px; background: var(--cyan); box-shadow: 0 0 8px var(--cyan); margin: -1px 0; }
  .empty { border: 1.5px dashed rgba(255, 255, 255, 0.18); border-radius: 12px; padding: 18px 12px; text-align: center; font-size: 13px; color: var(--dim); }
  .empty.on { border-color: var(--cyan); color: var(--text); background: rgba(100, 210, 255, 0.06); }
  .link { border: 0; background: none; color: var(--cyan); cursor: pointer; font: inherit; padding: 0; }
  .gname { font-size: 11px; font-weight: 600; margin: 2px 0; letter-spacing: 0.02em; }
</style>
