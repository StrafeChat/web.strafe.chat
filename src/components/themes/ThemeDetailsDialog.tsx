import { Icon } from '../ui/Icon';
import type { Component, JSX } from 'solid-js';
import { createEffect, createResource, createSignal, For, onCleanup, Show } from 'solid-js';
import type { DiscoverEntry } from '../../api/discover';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { Button } from '../ui/Button';
import { ThemePreview } from './ThemePreview';
import { setPreviewTheme } from '../../stores/appearance';
import { themeOfEntry, withThemeCss } from '../../lib/themeInstall';
import { downloadThemeCss } from '../../theme/themeCss';
import { appDialogActions, appSectionLabel, zLayer } from '../../theme/appChrome';
import { t } from '../../i18n';

/**
 * One theme from Discover, close up: a big miniature, who made it, its CSS in full (so anyone
 * can read what they are about to run), and "Try it", which applies it to the whole app until
 * the dialog closes. `actions` holds the caller's buttons (Install, or an administrator's
 * review buttons).
 */
export const ThemeDetailsDialog: Component<{ entry: DiscoverEntry; onClose: () => void; actions?: JSX.Element }> = (props) => {
  const [full] = createResource(() => props.entry, withThemeCss);
  const entry = () => (full.state === 'ready' ? full() : props.entry);
  const theme = () => themeOfEntry(entry());
  const [trying, setTrying] = createSignal(false);

  createEffect(() => setPreviewTheme(trying() ? theme() : null));
  onCleanup(() => setPreviewTheme(null));

  return (
    <ResponsiveDialog
      size="md"
      zClass={zLayer.modalStacked}
      onClose={props.onClose}
      title={props.entry.theme?.name ?? ''}
      icon="fa-solid fa-palette"
    >
      <Show when={theme()} fallback={<p class="text-sm text-destructive">{t('discover.themes.cannotApply')}</p>}>
        {(th) => (
          <div class="space-y-4" data-theme-details={props.entry.id}>
            <ThemePreview colors={th().colors} class="h-36" badge={!!th().css} />
            <div class="space-y-1">
              <p class="text-xs text-muted-foreground">
                <Show when={entry().theme?.author}>{(a) => <>{t('discover.themes.by', { name: a().display_name || a().username })} · </>}</Show>
                {th().appearance === 'light' ? t('settings.appearance.theme.light') : t('settings.appearance.theme.dark')}
              </p>
              <Show when={entry().tagline}>
                <p class="text-sm text-foreground">{entry().tagline}</p>
              </Show>
              <Show when={entry().tags.length > 0}>
                <div class="flex flex-wrap gap-1 pt-1">
                  <For each={entry().tags}>
                    {(tg) => <span class="rounded-md bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">{tg}</span>}
                  </For>
                </div>
              </Show>
            </div>
            <Show when={entry().theme?.has_css}>
              <div>
                <p class={`mb-1.5 ${appSectionLabel}`}>{t('discover.themes.cssTitle')}</p>
                <p class="mb-2 text-xs text-muted-foreground">{t('discover.themes.cssSafe')}</p>
                <Show when={!full.loading} fallback={<p class="text-xs text-muted-foreground">…</p>}>
                  <pre class="max-h-56 overflow-auto rounded-lg border border-border bg-background/70 p-3 font-mono text-[11px] leading-relaxed text-foreground" dir="ltr">
                    {th().css ?? ''}
                  </pre>
                </Show>
              </div>
            </Show>
            <div class={appDialogActions}>
              <Button variant="ghost" onClick={() => downloadThemeCss(th())}>
                <Icon class="fa-solid fa-download text-xs" aria-hidden="true" /> {t('themeEditor.downloadCss')}
              </Button>
              <Button variant={trying() ? 'primary' : 'outline'} aria-pressed={trying()} onClick={() => setTrying((v) => !v)}>
                <Icon class={`fa-solid ${trying() ? 'fa-eye-slash' : 'fa-eye'} text-xs`} aria-hidden="true" />{' '}
                {trying() ? t('discover.themes.stopTrying') : t('discover.themes.tryIt')}
              </Button>
              {props.actions}
            </div>
          </div>
        )}
      </Show>
    </ResponsiveDialog>
  );
};
