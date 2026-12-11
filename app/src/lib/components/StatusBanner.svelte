<script lang="ts">
  import { monitor } from '../store.svelte.ts';
</script>

{#if monitor.demo}
  <div class="banner info">Demo mode: showing simulated data for a sample gaming PC. Install Mitch Monitor on Windows to see real sensors.</div>
{:else if !monitor.connected && monitor.error === 'starting'}
  <div class="banner info">Starting the sensor service…</div>
{:else if !monitor.connected}
  <div class="banner bad">
    The sensor service isn't running{monitor.error ? ` (${monitor.error})` : ''}. It starts automatically when the app opens; if this persists, reinstall Mitch Monitor.
  </div>
{:else if monitor.hello && !monitor.hello.pawnio}
  <div class="banner warn">The PawnIO driver isn't installed, so CPU temperatures, clocks and motherboard sensors are missing. Re-run the Mitch Monitor installer to add it.</div>
{/if}

<style>
  .banner { border-radius: 12px; padding: 10px 14px; font-size: 13px; }
  .info { background: rgba(10, 132, 255, 0.16); border: 1px solid rgba(10, 132, 255, 0.4); }
  .warn { background: rgba(255, 159, 10, 0.14); border: 1px solid rgba(255, 159, 10, 0.4); }
  .bad { background: rgba(255, 69, 58, 0.16); border: 1px solid rgba(255, 69, 58, 0.45); }
</style>
