import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createMemo, createResource, createSignal, For, Show, untrack } from 'solid-js';
import {
  DISCOVER_TAGLINE_MAX,
  DISCOVER_TAGS_MAX,
  deleteTheme,
  listMyThemes,
  parseTags,
  submitTheme,
  updateTheme,
  type DiscoverEntry,
} from '../../api/discover';
import { appearance, setThemeId } from '../../stores/appearance';
import { confirmDialog } from '../../stores/confirmDialog';
import { installDiscoverTheme, installedTheme, themeOfEntry } from '../../lib/themeInstall';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { isApiError } from '../../api/ApiError';
import { BUILTIN_THEMES } from '../../theme/themes';
import { ThemePreview } from './ThemePreview';
import { ThemeDetailsDialog } from './ThemeDetailsDialog';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { appDialogActions, appSectionLabel, zLayer } from '../../theme/appChrome';
import { t } from '../../i18n';

function themeError(err: unknown): string {
  if (isApiError(err)) {
    if (err.code === 'theme_css_refused') return t('themeEditor.cssErrors.forbidden');
    if (err.code === 'too_many_themes') return t('discover.themes.tooMany');
    if (err.code === 'theme_invalid') return t('discover.themes.invalid');
  }
  return translateCaughtApiError(err, t)[0] ?? t('discover.themes.failed');
}

/** One card in the Themes directory. */
export const ThemeCard: Component<{ entry: DiscoverEntry; onOpen: () => void }> = (props) => {
  const theme = createMemo(() => themeOfEntry(props.entry));
  const installed = () => installedTheme(props.entry.id);
  const active = () => !!installed() && appearance.themeId === installed()!.id;
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');

  async function install() {
    const mine = installed();
    if (mine) {
      setThemeId(mine.id);
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (!(await installDiscoverTheme(props.entry))) setError(t('discover.themes.cannotApply'));
    } catch (err) {
      setError(themeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article class="flex flex-col gap-3 rounded-xl border border-border bg-card/60 p-3" data-discover-card={props.entry.id}>
      <button type="button" class="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => props.onOpen()} aria-label={t('discover.themes.details', { name: props.entry.theme?.name ?? '' })}>
        <Show when={theme()} fallback={<div class="h-24 rounded-xl border border-dashed border-border" />}>
          {(th) => <ThemePreview colors={th().colors} badge={props.entry.theme?.has_css} />}
        </Show>
      </button>
      <div class="min-w-0 px-1">
        <h2 class="truncate text-sm font-semibold text-foreground">{props.entry.theme?.name}</h2>
        <p class="truncate text-xs text-muted-foreground">
          <Show when={props.entry.theme?.author}>{(a) => <>{t('discover.themes.by', { name: a().display_name || a().username })} · </>}</Show>
          {props.entry.theme?.appearance === 'light' ? t('settings.appearance.theme.light') : t('settings.appearance.theme.dark')}
        </p>
      </div>
      <Show when={props.entry.tagline}>
        <p class="line-clamp-2 px-1 text-sm text-muted-foreground">{props.entry.tagline}</p>
      </Show>
      <Show when={props.entry.tags.length > 0}>
        <div class="flex flex-wrap gap-1 px-1">
          <For each={props.entry.tags}>{(tg) => <span class="rounded-md bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">{tg}</span>}</For>
        </div>
      </Show>
      <Show when={error()}>
        <p class="px-1 text-xs text-destructive" role="alert">{error()}</p>
      </Show>
      <div class="mt-auto flex gap-2 pt-1">
        <Button size="sm" variant="outline" class="flex-1" onClick={() => props.onOpen()}>
          {t('discover.themes.preview')}
        </Button>
        <Button size="sm" class="flex-1" variant={active() ? 'outline' : 'primary'} loading={busy()} disabled={active()} onClick={() => void install()}>
          <Show when={active()} fallback={installed() ? t('discover.themes.use') : t('discover.themes.install')}>
            <Icon class="fa-solid fa-check text-[10px]" aria-hidden="true" /> {t('discover.themes.inUse')}
          </Show>
        </Button>
      </div>
    </article>
  );
};

/** Install button for the details dialog (same behaviour as the card's). */
export const InstallThemeButton: Component<{ entry: DiscoverEntry; onDone?: () => void }> = (props) => {
  const [busy, setBusy] = createSignal(false);
  const installed = () => installedTheme(props.entry.id);
  return (
    <Button
      loading={busy()}
      onClick={async () => {
        setBusy(true);
        try {
          // From the dialog, install always refreshes the copy (the author may have updated it).
          if (await installDiscoverTheme(props.entry)) props.onDone?.();
        } finally {
          setBusy(false);
        }
      }}
    >
      <Icon class="fa-solid fa-download text-xs" aria-hidden="true" /> {installed() ? t('discover.themes.reinstall') : t('discover.themes.install')}
    </Button>
  );
};

const STATUS: Record<string, { icon: string; key: string }> = {
  pending: { icon: 'fa-hourglass-half text-warning', key: 'discover.themes.status.pending' },
  approved: { icon: 'fa-circle-check text-status-online', key: 'discover.themes.status.approved' },
  denied: { icon: 'fa-circle-xmark text-destructive', key: 'discover.themes.status.denied' },
};

/**
 * Publish a theme to Discover, or update one already submitted. The theme comes from the
 * person's own custom themes (made in Settings → Appearance); what is sent is its colours
 * and CSS. Editing the look sends it back to the administrators; only the blurb and tags
 * can change without that.
 */
export const PublishThemeDialog: Component<{ existing?: DiscoverEntry; onClose: () => void; onDone: () => void }> = (props) => {
  // Themes installed from someone else's listing are theirs to publish, not ours.
  const candidates = createMemo(() => appearance.customThemes.filter((th) => !th.source || th.source.discoverId === props.existing?.id));
  const initial = () => {
    const name = props.existing?.theme?.name;
    return (name && candidates().find((th) => th.name === name)?.id) || candidates()[0]?.id || '';
  };
  // The dialog is mounted per use, so its fields start from the submission once.
  const [themeId, setThemeIdLocal] = createSignal(untrack(initial));
  const [tagline, setTagline] = createSignal(untrack(() => props.existing?.tagline ?? ''));
  const [tags, setTags] = createSignal(untrack(() => (props.existing?.tags ?? []).join(', ')));
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const chosen = () => candidates().find((th) => th.id === themeId());

  async function submit() {
    const th = chosen();
    if (!th) return;
    const tagList = parseTags(tags());
    if (tagList.length > DISCOVER_TAGS_MAX) {
      setError(t('discover.listing.tooManyTags', { count: DISCOVER_TAGS_MAX }));
      return;
    }
    setBusy(true);
    setError('');
    const input = { name: th.name, appearance: th.appearance, colors: { ...th.colors }, css: th.css ?? '', description: tagline().trim(), tags: tagList };
    try {
      if (props.existing) await updateTheme(props.existing.id, input);
      else await submitTheme(input);
      props.onDone();
    } catch (err) {
      setError(themeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ResponsiveDialog
      size="md"
      zClass={zLayer.modalStacked}
      onClose={props.onClose}
      dismissible={!busy()}
      title={props.existing ? t('discover.themes.updateTitle') : t('discover.themes.publishTitle')}
      description={t('discover.themes.publishHint')}
      icon="fa-solid fa-palette"
    >
      <Show
        when={candidates().length > 0}
        fallback={<p class="text-sm text-muted-foreground">{t('discover.themes.noCustomThemes')}</p>}
      >
        <div class="space-y-4">
          <Select label={t('discover.themes.whichTheme')} value={themeId()} onValueChange={setThemeIdLocal}>
            <For each={candidates()}>{(th) => <option value={th.id}>{th.name}</option>}</For>
          </Select>
          <Show when={chosen()}>{(th) => <ThemePreview colors={th().colors} badge={!!th().css} />}</Show>
          <Input
            label={t('discover.listing.tagline')}
            value={tagline()}
            maxLength={DISCOVER_TAGLINE_MAX}
            placeholder={t('discover.themes.taglinePlaceholder')}
            onInput={(e) => setTagline(e.currentTarget.value)}
          />
          <Input
            label={t('discover.listing.tags')}
            value={tags()}
            placeholder={t('discover.themes.tagsPlaceholder')}
            onInput={(e) => setTags(e.currentTarget.value)}
          />
          <p class="text-xs text-muted-foreground">{t('discover.themes.reviewNote')}</p>
          <Show when={error()}>
            <p class="text-sm text-destructive" role="alert">{error()}</p>
          </Show>
        </div>
      </Show>
      <div class={`${appDialogActions} mt-5`}>
        <Button variant="ghost" disabled={busy()} onClick={props.onClose}>{t('common.cancel')}</Button>
        <Button loading={busy()} disabled={!chosen()} onClick={() => void submit()}>
          {props.existing ? t('discover.themes.saveUpdate') : t('discover.themes.submit')}
        </Button>
      </div>
    </ResponsiveDialog>
  );
};

/** The person's own submissions: where each stands, the administrators' note, update and withdraw. */
export const MyThemesPanel: Component<{ onChanged: () => void }> = (props) => {
  const [mine, { refetch }] = createResource(listMyThemes);
  const list = () => (mine.state === 'ready' ? mine() : []);
  const [publishing, setPublishing] = createSignal<{ existing?: DiscoverEntry } | null>(null);
  const [error, setError] = createSignal('');

  async function withdraw(e: DiscoverEntry) {
    const ok = await confirmDialog({
      title: t('discover.themes.withdrawTitle', { name: e.theme?.name ?? '' }),
      body: t('discover.themes.withdrawBody'),
      confirmLabel: t('discover.themes.withdraw'),
      tone: 'danger',
      icon: 'fa-solid fa-trash',
    });
    if (!ok) return;
    setError('');
    try {
      await deleteTheme(e.id);
      void refetch();
      props.onChanged();
    } catch (err) {
      setError(themeError(err));
    }
  }

  return (
    <section class="space-y-2 rounded-xl border border-border bg-card/40 p-3" data-my-themes>
      <div class="flex items-center justify-between gap-2">
        <p class={appSectionLabel}>{t('discover.themes.yours')}</p>
        <Button size="sm" onClick={() => setPublishing({})}>
          <Icon class="fa-solid fa-upload text-xs" aria-hidden="true" /> {t('discover.themes.publish')}
        </Button>
      </div>
      <Show when={error()}>
        <p class="text-sm text-destructive" role="alert">{error()}</p>
      </Show>
      <Show when={list().length > 0} fallback={<p class="text-xs text-muted-foreground">{t('discover.themes.yoursEmpty')}</p>}>
        <div class="space-y-1.5">
          <For each={list()}>
            {(e) => {
              const st = () => STATUS[e.status] ?? STATUS.pending!;
              const colors = () => themeOfEntry(e)?.colors ?? BUILTIN_THEMES[0]!.colors;
              return (
                <div class="flex items-center gap-3 rounded-lg px-1.5 py-1.5 hover:bg-muted/20" data-my-theme={e.id}>
                  <div class="w-20 shrink-0"><ThemePreview colors={colors()} class="h-12" /></div>
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-sm font-medium text-foreground">{e.theme?.name}</p>
                    <p class="truncate text-xs text-muted-foreground">
                      <Icon class={`fa-solid ${st().icon} text-[10px]`} aria-hidden="true" /> {t(st().key)}
                      <Show when={e.note}> · {e.note}</Show>
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setPublishing({ existing: e })}>{t('discover.themes.update')}</Button>
                  <Button size="sm" variant="ghost" onClick={() => void withdraw(e)}>{t('discover.themes.withdraw')}</Button>
                </div>
              );
            }}
          </For>
        </div>
      </Show>
      <Show when={publishing()}>
        {(p) => (
          <PublishThemeDialog
            existing={p().existing}
            onClose={() => setPublishing(null)}
            onDone={() => {
              setPublishing(null);
              void refetch();
              props.onChanged();
            }}
          />
        )}
      </Show>
    </section>
  );
};

/** The details dialog wired with Install, for the Discover page. */
export const DiscoverThemeDetails: Component<{ entry: DiscoverEntry; onClose: () => void }> = (props) => (
  <ThemeDetailsDialog entry={props.entry} onClose={props.onClose} actions={<InstallThemeButton entry={props.entry} onDone={props.onClose} />} />
);
