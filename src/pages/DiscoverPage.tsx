import { Icon } from '../components/ui/Icon';
import type { Component } from 'solid-js';
import { createMemo, createResource, createSignal, For, Show } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { MobileRailsOpenButton } from '../components/layout/MobileRailsOpenButton';
import { joinDiscoverSpace, listDiscoverBots, listDiscoverSpaces, listDiscoverThemes, type DiscoverEntry } from '../api/discover';
import { DiscoverThemeDetails, MyThemesPanel, ThemeCard } from '../components/themes/DiscoverThemes';
import { openBotInstall } from '../stores/botInstall';
import { getSpace } from '../api/spaces';
import { explainBannedJoin } from '../stores/banAppeal';
import { spaces, addOrUpdateSpace } from '../stores/spaces';
import { translateCaughtApiError } from '../lib/formatApiError';
import { MessageAvatar } from '../components/messageList/MessageAvatar';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Checkbox } from '../components/ui/Checkbox';
import { Input } from '../components/ui/Input';
import { ageKeepsOut } from '../stores/ageRestricted';
import { Tabs } from '../components/ui/Tabs';
import { appContentBand, appPageHeader, appPageTitle } from '../theme/appChrome';
import { botChanged, botFacts } from '../components/BotAbout';
import { JoinRule } from '../components/JoinRule';
import { instance } from '../stores/instance';
import { formatDate, t } from '../i18n';

type TabId = 'spaces' | 'bots' | 'themes';

function matches(e: DiscoverEntry, q: string): boolean {
  if (!q) return true;
  const hay = [e.tagline, ...e.tags, e.space?.name, e.space?.description, e.bot?.name, e.bot?.description, e.bot?.bot?.username, e.bot?.bot?.display_name, e.theme?.name, e.theme?.author?.username, e.theme?.author?.display_name];
  return hay.some((h) => h && h.toLowerCase().includes(q));
}

const Tag: Component<{ label: string }> = (props) => (
  <span class="rounded-md bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground ring-1 ring-inset ring-border/40">{props.label}</span>
);

/**
 * Discover: the spaces and bots this instance's administrators listed. Spaces can be
 * joined without an invite; a bot's card opens its install page.
 */
const DiscoverPage: Component = () => {
  const navigate = useNavigate();
  const [tab, setTab] = createSignal<TabId>('spaces');
  const [query, setQuery] = createSignal('');
  // Asked for on each visit rather than remembered.
  const [ageRestricted, setAgeRestricted] = createSignal(false);
  const [spaceList] = createResource(() => ({ ageRestricted: ageRestricted() }), (s) => listDiscoverSpaces(s.ageRestricted));
  const [botList] = createResource(() => listDiscoverBots());
  // Themes load the first time their tab opens, and again after the person changes their own.
  const [themeList, { refetch: refetchThemes }] = createResource(() => tab() === 'themes' || undefined, () => listDiscoverThemes());
  const [openTheme, setOpenTheme] = createSignal<DiscoverEntry | null>(null);
  // Read the listings through these, never the resources directly: a failed resource rethrows
  // its error when read, and with nothing above the page to catch it the update was dropped
  // before the "could not load" state below (`failed`) could ever render.
  const spacesLoaded = () => (spaceList.state === 'errored' ? undefined : spaceList());
  const botsLoaded = () => (botList.state === 'errored' ? undefined : botList());
  const themesLoaded = () => (themeList.state === 'errored' ? undefined : themeList.latest);
  const listFor = (id: TabId) => (id === 'spaces' ? spacesLoaded() : id === 'bots' ? botsLoaded() : themesLoaded());
  const [joining, setJoining] = createSignal('');
  const [error, setError] = createSignal('');

  const q = createMemo(() => query().trim().toLowerCase());
  /** Spaces and bots from the instances we federate with share the page; this narrows it to ours. */
  const originOf = (e: DiscoverEntry) => e.space?.origin_domain ?? e.bot?.origin_domain;
  const [scope, setScope] = createSignal<'all' | 'local'>('all');
  const anyRemote = createMemo(() => (tab() === 'themes' ? [] : (listFor(tab()) ?? [])).some(originOf));
  const visible = createMemo(() => {
    const list = listFor(tab()) ?? [];
    const scoped = tab() !== 'themes' && scope() === 'local' ? list.filter((e) => !originOf(e)) : list;
    return scoped.filter((e) => matches(e, q()));
  });
  const loading = () => (tab() === 'spaces' ? spaceList.loading : tab() === 'bots' ? botList.loading : themeList.loading && !themeList.latest);
  const failed = () => (tab() === 'spaces' ? spaceList.error : tab() === 'bots' ? botList.error : themeList.error);
  const isMember = (id: string) => spaces.spaces.some((s) => s.id === id);

  async function join(e: DiscoverEntry) {
    const card = e.space;
    if (!card) return;
    // A space from another instance is only ours once we mirror it, so "already a member"
    // is answered by the local id the join hands back, never by the origin's id.
    if (!card.origin_domain && isMember(card.id)) {
      navigate(`/spaces/${card.id}`);
      return;
    }
    setJoining(card.id);
    setError('');
    try {
      const joined = await joinDiscoverSpace(card.id, card.origin_domain);
      addOrUpdateSpace(await getSpace(joined.id));
      navigate(`/spaces/${joined.id}`);
    } catch (err) {
      const ref = card.origin_domain ? `${card.id}@${card.origin_domain}` : card.id;
      if (await explainBannedJoin(err, ref, card.name)) return;
      setError(translateCaughtApiError(err, t)[0] ?? t('discover.joinFailed'));
    } finally {
      setJoining('');
    }
  }

  function addBot(e: DiscoverEntry) {
    if (!e.bot) return;
    openBotInstall({ clientId: e.bot.origin_domain ? `${e.bot.application_id}@${e.bot.origin_domain}` : e.bot.application_id });
  }

  return (
    <div class="flex h-full min-h-0 flex-col" data-discover-page>
      <div class={`${appPageHeader} gap-3`}>
        <MobileRailsOpenButton />
        <div class="flex min-w-0 items-center gap-2">
          <Icon class="fa-solid fa-compass text-muted-foreground" aria-hidden="true" />
          <h1 class={appPageTitle}>{t('discover.title')}</h1>
        </div>
        <div class="hidden md:block">
          <Tabs<TabId>
            size="sm"
            value={tab()}
            onChange={setTab}
            items={[
              { id: 'spaces', label: t('discover.tabs.spaces') },
              { id: 'bots', label: t('discover.tabs.bots') },
            { id: 'themes', label: t('discover.tabs.themes') },
            ]}
          />
        </div>
      </div>
      <div class={`${appContentBand} shrink-0 px-3 py-2 md:hidden`}>
        <Tabs<TabId>
          size="sm"
          value={tab()}
          onChange={setTab}
          items={[
            { id: 'spaces', label: t('discover.tabs.spaces') },
            { id: 'bots', label: t('discover.tabs.bots') },
            { id: 'themes', label: t('discover.tabs.themes') },
          ]}
        />
      </div>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div class="w-full space-y-4 p-4">
          <p class="text-sm text-muted-foreground">{tab() === 'themes' ? t('discover.themes.subtitle') : t('discover.subtitle')}</p>
          <Show when={anyRemote()}>
            <Tabs<'all' | 'local'>
              size="sm"
              value={scope()}
              onChange={setScope}
              items={[
                { id: 'all', label: t('discover.scope.all') },
                { id: 'local', label: t('discover.scope.local') },
              ]}
            />
          </Show>
          <Show when={tab() === 'themes'}>
            <MyThemesPanel onChanged={() => void refetchThemes()} />
          </Show>
          <Input
            value={query()}
            placeholder={t('discover.search')}
            aria-label={t('discover.search')}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          <Show when={tab() === 'spaces' && !ageKeepsOut()}>
            <Checkbox checked={ageRestricted()} onChange={setAgeRestricted} label={t('ageRestricted.discover')} />
          </Show>
          <Show when={error()}>
            <p class="text-sm text-destructive" role="alert">{error()}</p>
          </Show>
          <Show when={!loading()} fallback={<p class="text-sm text-muted-foreground">…</p>}>
            <Show when={!failed()} fallback={<EmptyState icon="fa-triangle-exclamation" title={t('discover.loadFailed')} size="inline" />}>
              <Show
                when={visible().length > 0}
                fallback={
                  <EmptyState
                    icon="fa-compass"
                    title={q() ? t('discover.noResults') : tab() === 'spaces' ? t('discover.emptySpaces') : tab() === 'bots' ? t('discover.emptyBots') : t('discover.themes.empty')}
                    size="inline"
                  />
                }
              >
                <div class="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-4">
                  <For each={visible()}>
                    {(e) => (
                      <Show when={!e.theme} fallback={<ThemeCard entry={e} onOpen={() => setOpenTheme(e)} />}>
                      <Show when={e.space} fallback={<BotCard entry={e} onAdd={() => addBot(e)} />}>
                        {(card) => (
                          <article class="flex flex-col overflow-hidden rounded-xl border border-border/70 bg-card/60 transition-[border-color,background-color,box-shadow] duration-150 hover:border-border hover:bg-card/80 hover:shadow-md hover:shadow-black/20" data-discover-card={card().id}>
                            <div class="h-20 bg-gradient-to-br from-primary/30 to-primary/5" style={card().banner ? { 'background-image': `url(${card().banner})`, 'background-size': 'cover', 'background-position': 'center' } : undefined} />
                            <div class="-mt-6 flex flex-1 flex-col gap-2 px-4 pb-4">
                              {/* Space icons are squircles (as in the server rail), not round -
                                  MessageAvatar forces the image to rounded-full, which left a round
                                  icon inside this squircle border. Clip the image to the squircle instead. */}
                              <div class="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-card bg-primary/20 text-base font-medium text-foreground ring-1 ring-border/50">
                                {card().icon ? (
                                  <img loading="lazy" decoding="async" src={card().icon} alt="" class="size-full object-cover" />
                                ) : (
                                  (card().name?.[0] ?? '?').toUpperCase()
                                )}
                              </div>
                              <div class="min-w-0">
                                <h2 class="truncate text-sm font-semibold text-foreground">{card().name}</h2>
                                <Show when={card().origin_domain}>
                                  {(domain) => (
                                    <p class="truncate text-[11px] text-primary" title={t('discover.hostedOn', { domain: domain() })}>
                                      <Icon class="fa-solid fa-globe text-[10px]" aria-hidden="true" /> {domain()}
                                    </p>
                                  )}
                                </Show>
                                <p class="text-xs text-muted-foreground">
                                  <span class="inline-block size-2 rounded-full bg-status-online align-middle" aria-hidden="true" /> {t('discover.online', { count: card().online_count })} · {t('discover.members', { count: card().member_count })}
                                </p>
                              </div>
                              <p class="line-clamp-2 text-sm text-muted-foreground">{e.tagline || card().description}</p>
                              <JoinRule space={card()} host={card().origin_domain || instance.domain} />
                              <Show when={card().events?.length}>
                                <ul class="space-y-0.5 text-xs text-muted-foreground" data-discover-events>
                                  <For each={card().events}>
                                    {(ev) => (
                                      <li class="flex min-w-0 items-center gap-1.5">
                                        <Icon class="fa-solid fa-calendar-days shrink-0 text-[10px]" aria-hidden="true" />
                                        <span class="truncate text-foreground/90">{ev.title}</span>
                                        <time class="ms-auto shrink-0" dateTime={ev.start_at}>{formatDate(ev.start_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</time>
                                      </li>
                                    )}
                                  </For>
                                </ul>
                              </Show>
                              <Show when={e.tags.length > 0}>
                                <div class="flex flex-wrap gap-1"><For each={e.tags}>{(tg) => <Tag label={tg} />}</For></div>
                              </Show>
                              <div class="mt-auto pt-2">
                                <Button size="sm" class="w-full" variant={isMember(card().id) ? 'outline' : 'primary'} loading={joining() === card().id} onClick={() => void join(e)}>
                                  {isMember(card().id) ? t('discover.open') : t('discover.join')}
                                </Button>
                              </div>
                            </div>
                          </article>
                        )}
                      </Show>
                      </Show>
                    )}
                  </For>
                </div>
              </Show>
            </Show>
          </Show>
        </div>
      </div>
      <Show when={openTheme()}>{(e) => <DiscoverThemeDetails entry={e()} onClose={() => setOpenTheme(null)} />}</Show>
    </div>
  );
};

const BotCard: Component<{ entry: DiscoverEntry; onAdd: () => void }> = (props) => {
  const bot = () => props.entry.bot!;
  return (
    <article class="flex flex-col gap-3 rounded-xl border border-border/70 bg-card/60 p-4 transition-[border-color,background-color,box-shadow] duration-150 hover:border-border hover:bg-card/80 hover:shadow-md hover:shadow-black/20" data-discover-card={bot().application_id}>
      <div class="flex items-center gap-3">
        <MessageAvatar name={bot().bot?.display_name || bot().name} avatar={bot().bot?.avatar || bot().icon} user={bot().bot ?? bot().application_id} class="size-12 rounded-xl text-base" />
        <div class="min-w-0">
          <h2 class="truncate text-sm font-semibold text-foreground">{bot().bot?.display_name || bot().name}</h2>
          <Show when={bot().bot}>{(u) => <p class="truncate text-xs text-muted-foreground">@{u().username}</p>}</Show>
          <Show when={bot().origin_domain}>
            {(domain) => (
              <p class="truncate text-[11px] text-primary" title={t('discover.runsOn', { domain: domain() })}>
                <Icon class="fa-solid fa-globe text-[10px]" aria-hidden="true" /> {domain()}
              </p>
            )}
          </Show>
        </div>
      </div>
      <p class="line-clamp-3 text-sm text-muted-foreground">{props.entry.tagline || bot().description}</p>
      <Show when={bot().about}>
        {(about) => (
          <div class="space-y-0.5 text-xs text-muted-foreground" data-bot-facts>
            <p>{botFacts(about())}</p>
            <Show when={botChanged(about())}>{(changed) => <p>{changed()}</p>}</Show>
          </div>
        )}
      </Show>
      <Show when={props.entry.tags.length > 0}>
        <div class="flex flex-wrap gap-1"><For each={props.entry.tags}>{(tg) => <Tag label={tg} />}</For></div>
      </Show>
      <div class="mt-auto pt-1">
        <Button size="sm" class="w-full" onClick={props.onAdd}>
          <Icon class="fa-solid fa-plus text-[10px]" aria-hidden="true" /> {t('discover.addBot')}
        </Button>
      </div>
    </article>
  );
};

export default DiscoverPage;
