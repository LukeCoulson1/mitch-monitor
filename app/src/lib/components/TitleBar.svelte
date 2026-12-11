<script lang="ts">
  import { inTauri } from '../source.ts';
  async function win() {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    return getCurrentWindow();
  }
</script>

<div class="bar" data-tauri-drag-region>
  <span class="title" data-tauri-drag-region>Mitch Monitor</span>
  {#if inTauri}
    <div class="ctl">
      <button aria-label="Minimize" onclick={async () => (await win()).minimize()}><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 5h8" stroke="currentColor" stroke-width="1.2" /></svg></button>
      <button aria-label="Maximize" onclick={async () => (await win()).toggleMaximize()}><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect x="1" y="1" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2" /></svg></button>
      <button aria-label="Close" class="close" onclick={async () => (await win()).close()}><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" stroke-width="1.2" /></svg></button>
    </div>
  {/if}
</div>

<style>
  .bar { height: 34px; display: flex; align-items: center; justify-content: space-between; padding-left: 16px; flex: 0 0 auto; }
  .title { font-size: 12px; color: var(--faint); font-weight: 500; }
  .ctl { display: flex; height: 100%; }
  .ctl button { width: 46px; height: 100%; border: 0; background: transparent; color: var(--dim); cursor: pointer; display: flex; align-items: center; justify-content: center; }
  .ctl button:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
  .ctl .close:hover { background: #c42b1c; }
</style>
