<script lang="ts">
  // Side drawer for building a custom card: every sensor, searchable, dragged (or +) into a card.
  import { monitor } from '../store.svelte.ts';
  import { settings } from '../settings.svelte.ts';
  import { cards, cardLabel } from '../customcards.svelte.ts';
  import { withUnit } from '../format.ts';
  import type { HardwareInfo, SensorInfo } from '../types.ts';

  let query = $state('');
  let open = $state<Record<string, boolean>>({});
  const T = $derived(settings.v.tempUnit);
  const card = $derived(cards.editing ? cards.byId(cards.editing) : undefined);

  const groups = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const derived = monitor.layout?.derived ?? [];
    return monitor.inventory
      .map((h) => {
        const all: SensorInfo[] = [...h.sensors, ...derived.filter((d) => d.hwId === h.id).map((d) => d.info)];
        const sensors = all
          .map((s) => ({ s, label: cardLabel(h, s) }))
          .filter(({ s, label }) => !q || label.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || h.name.toLowerCase().includes(q) || s.type.toLowerCase().includes(q));
        return { h, sensors };
      })
      .filter((g) => g.sensors.length);
  });
  const isOpen = (h: HardwareInfo) => !!query.trim() || (open[h.id] ?? false);
  const KIND: Record<string, string> = { GpuAmd: 'GPU', GpuNvidia: 'GPU', GpuIntel: 'GPU', Cpu: 'CPU', Memory: 'Memory', Storage: 'Drive', SuperIO: 'Board', Motherboard: 'Board', Network: 'Network', Game: 'Game', System: 'System' };
</script>

{#if card}
  <aside class="picker" data-picker aria-label="Add sensors to {card.title}">
    <header>
      <div>
        <div class="lbl">Adding to</div>
        <div class="ttl">{card.title}</div>
      </div>
      <button class="btn primary" onclick={() => (cards.editing = null)}>Done</button>
    </header>
    <p class="hint">Drag a sensor onto any of your cards, or tap <b>+</b>. Drag rows between cards to move them, and drag one off a card to remove it. While this is open, you can also drag sensors out of the built-in cards.</p>
    <div class="newcard" class:on={cards.drag?.over === 'new'} data-newcard>
      {#if cards.drag}Drop here to start a new card{:else}<button class="link" onclick={() => cards.create()}>+ New card</button>{/if}
    </div>
    <input type="search" placeholder="Search sensors" bind:value={query} aria-label="Search sensors" />
    <div class="list">
      {#each groups as { h, sensors } (h.id)}
        <button class="hw" onclick={() => (open[h.id] = !isOpen(h))} aria-expanded={isOpen(h)}>
          <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate({isOpen(h) ? 90 : 0}deg)"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.5" /></svg>
          <span class="hwname">{h.name}</span><span class="lbl">{KIND[h.kind] ?? h.kind} · {sensors.length}</span>
        </button>
        {#if isOpen(h)}
          {#each sensors as { s, label } (s.id)}
            {@const on = cards.has(card.id, s.id)}
            <div class="s" role="listitem" onpointerdown={(e) => cards.grab(e, s.id, null, label)} title="{h.name} · {s.name}">
              <span class="grip" aria-hidden="true">⋮⋮</span>
              <span class="nm">{label}</span>
              <span class="num v">{withUnit(s, monitor.values[s.id] ?? null, T)}</span>
              <button class="add" class:on aria-pressed={on} aria-label="{on ? 'Remove' : 'Add'} {label} {on ? 'from' : 'to'} {card.title}"
                onclick={() => (on ? cards.removeRow(card.id, s.id) : cards.add(card.id, s.id))}>{on ? '✓' : '+'}</button>
            </div>
          {/each}
        {/if}
      {/each}
    </div>
  </aside>
{/if}

{#if cards.drag}
  <div class="ghost" class:remove={cards.drag.over === 'remove'} style="left:{cards.drag.x + 12}px; top:{cards.drag.y - 14}px">
    {cards.drag.over === 'remove' ? 'Remove ' : ''}{cards.drag.label}
  </div>
{/if}

<style>
  .picker {
    position: fixed; z-index: 40; top: 52px; right: 12px; bottom: 12px; width: 330px;
    display: flex; flex-direction: column; gap: 10px; padding: 14px;
    border-radius: 18px; background: #050505; border: 1px solid var(--glass-border);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 20px 60px rgba(0, 0, 0, 0.9);
  }
  header { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  .ttl { font-size: 16px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 200px; }
  .hint { margin: 0; font-size: 12px; color: var(--dim); line-height: 1.45; }
  .newcard { border: 1.5px dashed rgba(255, 255, 255, 0.2); border-radius: 12px; padding: 10px; text-align: center; font-size: 13px; color: var(--dim); }
  .newcard.on { border-color: var(--cyan); background: rgba(100, 210, 255, 0.08); color: var(--text); }
  .link { border: 0; background: none; color: var(--cyan); cursor: pointer; font: inherit; padding: 0; }
  .list { flex: 1; overflow-y: auto; margin: 0 -6px; padding: 0 6px; }
  .hw { display: flex; align-items: center; gap: 7px; width: 100%; padding: 9px 2px 5px; border: 0; background: none; cursor: pointer; text-align: left; border-top: 1px solid rgba(255, 255, 255, 0.1); }
  .hw:first-child { border-top: 0; }
  .hw svg { color: var(--dim); transition: transform 0.15s; flex: none; }
  .hwname { font-weight: 600; font-size: 13px; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .s { display: grid; grid-template-columns: 14px minmax(0, 1fr) auto 26px; gap: 6px; align-items: center; padding: 4px 4px; border-radius: 8px; font-size: 13px; cursor: grab; }
  .s:hover { background: rgba(255, 255, 255, 0.06); }
  .grip { color: var(--faint); font-size: 10px; letter-spacing: -2px; }
  .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .v { color: var(--dim); font-size: 12px; white-space: nowrap; }
  .add { width: 24px; height: 24px; border-radius: 7px; border: 1px solid rgba(255, 255, 255, 0.16); background: rgba(255, 255, 255, 0.06); cursor: pointer; padding: 0; font-size: 14px; }
  .add:hover { background: rgba(255, 255, 255, 0.14); }
  .add.on { color: var(--cyan); border-color: rgba(100, 210, 255, 0.5); }
  .ghost {
    position: fixed; z-index: 60; pointer-events: none; padding: 6px 12px; border-radius: 10px; font-size: 13px; font-weight: 500;
    background: #111; border: 1px solid rgba(100, 210, 255, 0.6); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.8); white-space: nowrap;
  }
  .ghost.remove { border-color: var(--red); color: var(--red); }
</style>
