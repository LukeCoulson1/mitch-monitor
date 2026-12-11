<script lang="ts">
  export type Page = 'overview' | 'sensors' | 'sessions' | 'settings';
  let { page, onnav }: { page: Page; onnav: (p: Page) => void } = $props();
  const items: { id: Page; label: string; d: string }[] = [
    { id: 'overview', label: 'Overview', d: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8z' },
    { id: 'sensors', label: 'All sensors', d: 'M4 6h16M4 12h16M4 18h10' },
    { id: 'sessions', label: 'Game sessions', d: 'M7 7h10a4 4 0 0 1 4 4v3a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-3a4 4 0 0 1 4-4zM8 11v3M6.5 12.5h3M16 12h.01M18 13.5h.01' },
    { id: 'settings', label: 'Settings', d: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2' },
  ];
</script>

<nav aria-label="Main">
  <svg class="logo" width="30" height="30" viewBox="0 0 30 30" role="img" aria-label="Mitch Monitor">
    <circle cx="15" cy="15" r="12" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="4" />
    <circle cx="15" cy="15" r="12" fill="none" stroke="#ff453a" stroke-width="4" stroke-linecap="round" stroke-dasharray="54 76" transform="rotate(-90 15 15)" />
    <circle cx="15" cy="15" r="6" fill="none" stroke="#0a84ff" stroke-width="4" stroke-linecap="round" stroke-dasharray="28 38" transform="rotate(-90 15 15)" />
  </svg>
  {#each items as it}
    <button class:on={page === it.id} aria-current={page === it.id ? 'page' : undefined} aria-label={it.label} title={it.label} onclick={() => onnav(it.id)}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d={it.d} /></svg>
    </button>
  {/each}
</nav>

<style>
  nav { flex: 0 0 64px; box-sizing: border-box; padding: 14px 10px; display: flex; flex-direction: column; align-items: center; gap: 6px; background: #000; border-right: 1px solid rgba(255, 255, 255, 0.08); }
  .logo { margin-bottom: 12px; }
  button { width: 44px; height: 44px; border-radius: 12px; border: 0; background: transparent; color: var(--dim); cursor: pointer; display: flex; align-items: center; justify-content: center; }
  button:hover { color: #fff; background: rgba(255, 255, 255, 0.06); }
  button.on { background: rgba(255, 255, 255, 0.14); color: #fff; }
</style>
