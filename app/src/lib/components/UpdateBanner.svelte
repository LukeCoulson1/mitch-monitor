<script lang="ts">
  import { updates } from '../updates.svelte.ts';
  let showNotes = $state(false);
</script>

{#if !updates.dismissed && (updates.status === 'available' || updates.status === 'downloading' || updates.status === 'installing' || (updates.status === 'error' && updates.version))}
  <div class="banner" role="status">
    <div class="msg">
      {#if updates.status === 'downloading'}
        <strong>Downloading Mitch Monitor {updates.version}…</strong>
        <div class="bar"><div class="fill" style="width:{Math.round(updates.progress * 100)}%"></div></div>
      {:else if updates.status === 'installing'}
        <strong>Installing {updates.version}.</strong> Accept the Windows prompt; Mitch Monitor reopens when it's done.
      {:else if updates.status === 'error'}
        <strong>The update didn't install.</strong> <span class="dim">{updates.error}</span>
      {:else}
        <strong>Mitch Monitor {updates.version} is available.</strong> <span class="dim">You have {updates.current}.</span>
        {#if updates.notes}<button class="link" onclick={() => (showNotes = !showNotes)}>{showNotes ? 'Hide' : "What's new"}</button>{/if}
      {/if}
    </div>
    {#if updates.status === 'available' || updates.status === 'error'}
      <div class="actions">
        <button class="btn" onclick={() => (updates.dismissed = true)}>Later</button>
        <button class="btn primary" onclick={() => updates.install()}>{updates.status === 'error' ? 'Try again' : 'Update now'}</button>
      </div>
    {/if}
  </div>
  {#if showNotes && updates.notes}<pre class="notes">{updates.notes}</pre>{/if}
{/if}

<style>
  .banner { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; border-radius: 12px; padding: 10px 14px; font-size: 13px;
    background: rgba(48, 209, 88, 0.12); border: 1px solid rgba(48, 209, 88, 0.45); }
  .msg { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
  .dim { color: var(--dim); }
  .actions { display: flex; gap: 8px; }
  .link { border: 0; background: none; color: var(--cyan); cursor: pointer; padding: 0; font-size: 13px; }
  .bar { width: 220px; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
  .fill { height: 100%; background: var(--green); transition: width 0.2s; }
  .notes { margin: 0; white-space: pre-wrap; font: inherit; font-size: 13px; color: var(--dim); border-radius: 12px; padding: 12px 14px; border: 1px solid var(--line); }
</style>
