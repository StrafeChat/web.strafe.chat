import type { Component } from 'solid-js';
import { createMemo, createSignal, For, lazy, onCleanup, onMount, Show, Suspense } from 'solid-js';
import { Icon } from '../ui/Icon';
import { instance, regionName } from '../../stores/instance';
import { chosenRegionDown, chosenRegionId, measureRegion, regionLocked, selectRegion, switchingRegion } from '../../stores/region';
import { stargate } from '../../stores/stargate';
import { t } from '../../i18n';
import { settingsSectionTitle as sectionTitle } from './settingsChrome';

const RegionMap = lazy(() => import('./RegionMap'));

/** Pick which of the instance's regions this device connects to. Kept per device: what is
 * close to a phone on a trip is not what is close to the computer at home. */
export const RegionSettingsPage: Component = () => {
  const [pings, setPings] = createSignal<Record<string, number | null>>({});
  const [pending, setPending] = createSignal<string | null | undefined>(undefined);
  const [failed, setFailed] = createSignal<string | null | undefined>(undefined);

  // Null while reconnecting, so the turtle stays put instead of vanishing between regions.
  const connected = createMemo<string | null>((prev) => stargate.region ?? prev, null);
  const destination = () => switchingRegion() ?? connected();
  const busy = () => pending() !== undefined;
  const selected = () => (busy() ? pending()! : chosenRegionId());

  onMount(() => {
    let gone = false;
    onCleanup(() => {
      gone = true;
    });
    for (const r of instance.regions) {
      void measureRegion(r.apiUrl).then((ms) => {
        if (!gone) setPings((p) => ({ ...p, [r.id]: ms }));
      });
    }
  });

  async function choose(id: string | null) {
    if (busy() || regionLocked()) return;
    setFailed(undefined);
    setPending(id);
    try {
      if (!(await selectRegion(id))) setFailed(id);
    } finally {
      setPending(undefined);
    }
  }

  const status = () => {
    const to = switchingRegion();
    if (to) return t('settings.region.switching', { region: regionName(to) });
    const at = connected();
    return at ? t('settings.region.connected', { region: regionName(at) }) : t('settings.region.connecting');
  };

  const pingText = (id: string) => {
    const ms = pings()[id];
    if (ms === undefined) return '';
    return ms === null ? t('settings.region.noAnswer') : t('settings.region.ping', { ms });
  };

  const options = () => [
    { id: null as string | null, name: t('settings.region.automatic'), hint: t('settings.region.automaticHint') },
    ...instance.regions.map((r) => ({ id: r.id as string | null, name: r.name, hint: '' })),
  ];

  return (
    <div class="max-w-3xl space-y-6">
      <section class="space-y-3">
        <div class="h-56 overflow-hidden rounded-2xl border border-border bg-[#121316] sm:h-72">
          <Suspense>
            <RegionMap
              regions={instance.regions}
              region={destination()}
              label={destination() ? t('settings.region.mapLabel', { region: regionName(destination()!) }) : ''}
            />
          </Suspense>
        </div>
        <p class="px-0.5 text-sm text-muted-foreground" role="status">
          {status()}
        </p>
      </section>

      <Show when={chosenRegionDown()}>
        <p class="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground">
          {t('settings.region.down', { region: regionName(chosenRegionId() ?? '') })}
        </p>
      </Show>
      <Show when={failed() !== undefined}>
        <p class="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-foreground" role="alert">
          {t('settings.region.failed')}
        </p>
      </Show>

      <section class="space-y-3">
        <h3 class={sectionTitle} id="region-pick">
          {t('settings.region.pickTitle')}
        </h3>
        <div class="grid gap-2" role="radiogroup" aria-labelledby="region-pick">
          <For each={options()}>
            {(o) => {
              const active = () => o.id === selected();
              return (
                <button
                  type="button"
                  role="radio"
                  aria-checked={active()}
                  disabled={busy() || regionLocked()}
                  class={`flex items-center gap-3 rounded-xl border px-4 py-3 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed ${
                    active()
                      ? 'border-primary/60 bg-primary/10 ring-1 ring-inset ring-primary/40'
                      : 'border-border bg-muted/20 enabled:hover:bg-muted/30 disabled:opacity-60'
                  }`}
                  onClick={() => void choose(o.id)}
                >
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-sm font-semibold text-foreground">{o.name}</span>
                    <Show when={o.hint}>
                      <span class="block text-xs leading-snug text-muted-foreground">{o.hint}</span>
                    </Show>
                  </span>
                  <Show when={o.id !== null}>
                    <span class="shrink-0 text-sm tabular-nums text-muted-foreground">{pingText(o.id!)}</span>
                  </Show>
                  <Icon
                    class={`fa-solid fa-circle-check text-primary ${active() ? '' : 'invisible'}`}
                    aria-hidden="true"
                  />
                </button>
              );
            }}
          </For>
        </div>
        <p class="px-0.5 text-xs leading-snug text-muted-foreground">
          {regionLocked() ? t('settings.region.inCall') : t('settings.region.about')}
        </p>
      </section>
    </div>
  );
};
