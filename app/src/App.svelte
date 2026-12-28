<script lang="ts">
  import { onMount } from 'svelte';
  import { connect, send, invokeSafe } from './lib/source.ts';
  import { settings } from './lib/settings.svelte.ts';
  import { monitor } from './lib/store.svelte.ts';
  import { recorder } from './lib/sessions.svelte.ts';
  import { startAlerts } from './lib/alerts.ts';
  import TitleBar from './lib/components/TitleBar.svelte';
  import Rail, { type Page } from './lib/components/Rail.svelte';
  import Overview from './lib/components/Overview.svelte';
  import Sensors from './lib/components/Sensors.svelte';
  import Sessions from './lib/components/Sessions.svelte';
  import Settings from './lib/components/Settings.svelte';
  import Widget from './lib/components/Widget.svelte';
  import StatusBanner from './lib/components/StatusBanner.svelte';
  import UpdateBanner from './lib/components/UpdateBanner.svelte';
  import { updates } from './lib/updates.svelte.ts';
  import { captureErrors, logError } from './lib/errlog.ts';

  const isWidget = new URLSearchParams(location.search).get('view') === 'widget';
  const pages: Page[] = ['overview', 'sensors', 'sessions', 'settings'];
  const fromHash = () => (pages.find((p) => '#' + p === location.hash.split('/')[0]) ?? 'overview');
  let page = $state<Page>(fromHash());
  function nav(p: Page) {
    page = p;
    history.replaceState(null, '', '#' + p);
  }

  $effect(() => {
    document.documentElement.classList.toggle('comfortable', !settings.v.compact);
  });

  onMount(() => {
    captureErrors();
    void connect(() => {
      if (isWidget) return;
      // (re)apply settings whenever the service (re)connects
      send({ cmd: 'interval', ms: settings.v.intervalMs });
      send({ cmd: 'pingHost', host: settings.v.pingHost });
    });
    // the widget tracks gameplay too, so its 1% low matches the main window
    if (isWidget) recorder.start({ save: false });
    if (!isWidget) {
      recorder.start();
      startAlerts();
      void updates.start();
      void invokeSafe('set_game_rules', { enabled: settings.v.gameDetection, allow: settings.v.gameAllow, deny: settings.v.gameDeny });
      void invokeSafe('set_close_to_tray', { enabled: settings.v.closeToTray });
      void invokeSafe('set_widget', { enabled: settings.v.widget.enabled, clickThrough: settings.v.widget.clickThrough });
    }
  });

  // re-run the curation when a visibility override changes in the other window
  $effect(() => {
    void settings.version;
    if (monitor.inventory.length) monitor.relayout();
  });
</script>

{#if isWidget}
  <Widget />
{:else}
  <div class="shell wallpaper">
    <TitleBar />
    <div class="window">
      <Rail {page} onnav={nav} />
      <main>
        <UpdateBanner />
        <StatusBanner />
        <!-- a page that throws while drawing shows a note instead of freezing the app; the rail keeps working -->
        {#key page}
          <svelte:boundary onerror={(e) => logError('page ' + page, e)}>
            {#if page === 'overview'}<Overview />
            {:else if page === 'sensors'}<Sensors />
            {:else if page === 'sessions'}<Sessions />
            {:else}<Settings />{/if}
            {#snippet failed(_error, reset)}
              <div class="glass pagefail">
                <b>This page hit a problem and couldn't be shown.</b>
                <span>The other pages still work. Settings → Diagnostics → Save report makes a file you can send to Luke.</span>
                <button class="btn" onclick={reset}>Try again</button>
              </div>
            {/snippet}
          </svelte:boundary>
        {/key}
      </main>
    </div>
  </div>
{/if}

<style>
  .shell { height: 100%; display: flex; flex-direction: column; }
  .window { flex: 1; min-height: 0; display: flex; overflow: hidden; }
  main { flex: 1; min-width: 0; overflow-y: auto; box-sizing: border-box; padding: 16px 18px 22px; display: flex; flex-direction: column; gap: 14px; }
  .pagefail { margin: 24px 0; padding: 18px 20px; border-radius: 16px; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
</style>
