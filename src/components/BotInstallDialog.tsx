import { Icon } from './ui/Icon';
import type { Component } from 'solid-js';
import { createEffect, createMemo, createResource, createSignal, For, on, Show } from 'solid-js';
import { authorize, getAuthorizeInfo, type AuthorizeInfo, type InstallTarget } from '../api/developers';
import { auth } from '../stores/auth';
import { botInstallRequest, closeBotInstall, type BotInstallRequest } from '../stores/botInstall';
import { BotHomeNotice } from './BotHomeNotice';
import { MessageAvatar } from './messageList/MessageAvatar';
import { Button } from './ui/Button';
import { Checkbox } from './ui/Checkbox';
import { SearchInput } from './ui/SearchInput';
import { ResponsiveDialog } from './ui/ResponsiveDialog';
import { andPerms, hasAnyPerm, hasPerm, orPerms, parsePerm, PermAdministrator, SPACE_ROLE_PERM_ROWS, togglePerm, toWire } from '../lib/spacePermissions';
import { describeAuthorizeError } from '../lib/oauthErrors';
import { requestNavigate } from '../lib/notifications';
import { closeUserSettings } from '../stores/userSettingsModal';
import { appDialogActions, appSectionLabel, zLayer } from '../theme/appChrome';
import { t } from '../i18n';

type Step = 'space' | 'permissions' | 'done';

/** The space the app is showing, so a bot added from inside a space offers that one first. */
function currentSpaceId(): string | undefined {
  return /^\/spaces\/(\d+)/.exec(window.location.pathname)?.[1];
}

const SpaceIcon: Component<{ space: InstallTarget; class?: string }> = (props) => (
  <span
    class={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted text-xs font-semibold text-foreground ring-1 ring-border/50 ${props.class ?? 'size-10'}`}
    aria-hidden="true"
  >
    <Show when={props.space.icon} fallback={props.space.name_acronym || props.space.name.slice(0, 2)}>
      <img src={props.space.icon} alt="" class="size-full object-cover" draggable={false} />
    </Show>
  </span>
);

/**
 * Adding a bot to a space without leaving the app (Discord's in-client flow): pick one of the
 * spaces you manage, review what the bot asked to be allowed (unchecking anything you would
 * rather not grant), add it. The same server endpoints as the consent page
 * (`/oauth2/authorize/info`, then the approval), so the server stays the authority on which
 * spaces and permissions are offered. Opened through stores/botInstall.ts.
 */
export const BotInstallDialog: Component = () => {
  const [step, setStep] = createSignal<Step>('space');
  const [spaceId, setSpaceId] = createSignal('');
  const [granted, setGranted] = createSignal(0);
  const [query, setQuery] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');

  const [info] = createResource(
    () => {
      const r = botInstallRequest();
      return r && auth.token ? r : null;
    },
    (r: BotInstallRequest) =>
      getAuthorizeInfo({ response_type: 'code', client_id: r.clientId, redirect_uri: '', scope: 'bot', permissions: r.permissions }),
  );
  // Never info() directly: an errored resource rethrows on every read.
  const data = (): AuthorizeInfo | undefined => (info.state === 'ready' ? info() : undefined);

  const targets = () => data()?.spaces ?? [];
  const target = () => targets().find((s) => s.id === spaceId());
  const locked = () => !!botInstallRequest()?.lockSpace && targets().some((s) => s.id === botInstallRequest()?.spaceId);
  const grantable = () => parsePerm(target()?.grantable_permissions);
  const requestedRows = createMemo(() => {
    const bits = parsePerm(data()?.permissions);
    return SPACE_ROLE_PERM_ROWS.filter((r) => hasPerm(bits, r.bit));
  });
  const canGrant = (bit: number) => hasAnyPerm(grantable(), orPerms(bit, PermAdministrator));
  const botName = () => {
    const d = data();
    return d?.bot?.display_name || d?.bot?.username || d?.application.name || '';
  };
  const shownSpaces = createMemo(() => {
    const q = query().trim().toLowerCase();
    return q ? targets().filter((s) => s.name.toLowerCase().includes(q)) : targets();
  });

  // Every open starts over.
  createEffect(
    on(botInstallRequest, () => {
      setStep('space');
      setSpaceId('');
      setQuery('');
      setError('');
      setBusy(false);
    }),
  );
  // The space the link names, else the one being looked at, once the list is known.
  createEffect(
    on(data, (d) => {
      if (!d) return;
      const list = d.spaces ?? [];
      const wanted = [botInstallRequest()?.spaceId, currentSpaceId()].find((id) => id && list.some((s) => s.id === id));
      setSpaceId(wanted ?? (list.length === 1 ? list[0].id : ''));
    }),
  );
  // What can be granted differs per space: re-check the boxes whenever the space changes.
  createEffect(() => {
    const d = data();
    if (!d) return;
    const g = grantable();
    const asked = parsePerm(d.permissions);
    setGranted(hasPerm(g, PermAdministrator) ? asked : andPerms(asked, g));
  });

  function close() {
    if (busy()) return;
    closeBotInstall();
  }

  async function install() {
    const r = botInstallRequest();
    const sid = spaceId();
    if (!r || !sid) return;
    setBusy(true);
    setError('');
    try {
      await authorize({
        response_type: 'code',
        client_id: r.clientId,
        redirect_uri: '',
        scope: 'bot',
        space_id: sid,
        permissions: toWire(granted()),
      });
      setStep('done');
    } catch (e) {
      setError(describeAuthorizeError(e));
    } finally {
      setBusy(false);
    }
  }

  function next() {
    if (!spaceId()) return;
    setError('');
    if (requestedRows().length === 0) void install();
    else setStep('permissions');
  }

  function openSpace() {
    const sid = spaceId();
    closeBotInstall();
    closeUserSettings();
    if (sid) requestNavigate(`/spaces/${sid}`);
  }

  const header = (d: AuthorizeInfo) => (
    <div class="mb-5 flex flex-col items-center text-center">
      <div class="relative mb-3">
        <MessageAvatar name={botName()} avatar={d.bot?.avatar || d.application.icon} user={d.bot ?? d.application.id} class="size-16 text-xl" />
        <span class="absolute -bottom-1 -end-1 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground ring-4 ring-popover">
          <Icon class="fa-solid fa-robot text-[10px]" aria-hidden="true" />
        </span>
      </div>
      <h2 id="bot-install-title" class="text-lg font-semibold leading-snug text-foreground" data-bot-install-title>
        {step() === 'done' ? t('oauth.addedTitle', { bot: botName() }) : t('botInstall.title', { bot: botName() })}
      </h2>
      <Show when={step() !== 'done' && d.application.description}>
        <p class="mt-1 line-clamp-3 text-sm text-muted-foreground">{d.application.description}</p>
      </Show>
      <Show when={step() !== 'done'}>
        <p class="mt-2 text-xs text-muted-foreground">
          {t('oauth.subtitle', { name: auth.user?.display_name || auth.user?.username || '' })}
        </p>
      </Show>
    </div>
  );

  return (
    <Show when={botInstallRequest()}>
      <ResponsiveDialog size="sm" zClass={zLayer.modalStacked} onClose={close} dismissible={!busy()} closeButton labelledBy="bot-install-title">
        <div data-bot-install-dialog>
          <Show
            when={data()}
            fallback={
              <div class="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
                <Show
                  when={info.state === 'errored'}
                  fallback={<span class="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-label={t('common.loading')} />}
                >
                  <Icon class="fa-solid fa-triangle-exclamation text-2xl text-destructive" aria-hidden="true" />
                  <p class="text-sm text-foreground" data-bot-install-error>
                    {describeAuthorizeError(info.error)}
                  </p>
                  <Button variant="outline" onClick={close}>
                    {t('common.close')}
                  </Button>
                </Show>
              </div>
            }
          >
            {(d) => (
              <>
                {header(d())}
                <Show when={step() !== 'done' && d().home_domain}>{(domain) => <BotHomeNotice domain={domain()} class="mb-4" />}</Show>

                {/* 1. Where. */}
                <Show when={step() === 'space'}>
                  <Show
                    when={targets().length > 0}
                    fallback={
                      <p class="rounded-lg border border-border bg-muted/30 px-3 py-3 text-sm text-muted-foreground" data-bot-install-no-spaces>
                        {t('oauth.noSpaces')}
                      </p>
                    }
                  >
                    <p class={`mb-2 ${appSectionLabel}`}>{t('oauth.addToSpace')}</p>
                    <Show
                      when={!locked()}
                      fallback={
                        <div class="flex items-center gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                          <SpaceIcon space={target()!} />
                          <div class="min-w-0">
                            <div class="truncate text-sm font-medium text-foreground">{target()?.name}</div>
                            <Show when={target()?.hosted_on}>
                              {(domain) => <div class="truncate text-xs text-muted-foreground">{t('space.hostedOn', { domain: domain() })}</div>}
                            </Show>
                          </div>
                        </div>
                      }
                    >
                      <Show when={targets().length > 6}>
                        <SearchInput
                          class="mb-2"
                          value={query()}
                          onValueChange={setQuery}
                          placeholder={t('botInstall.searchSpaces')}
                          aria-label={t('botInstall.searchSpaces')}
                        />
                      </Show>
                      <div class="max-h-64 space-y-0.5 overflow-y-auto pe-1" role="radiogroup" aria-label={t('oauth.addToSpace')}>
                        <For each={shownSpaces()} fallback={<p class="py-6 text-center text-sm text-muted-foreground">{t('botInstall.noMatch')}</p>}>
                          {(s) => {
                            const on = () => s.id === spaceId();
                            return (
                              <button
                                type="button"
                                role="radio"
                                aria-checked={on()}
                                data-bot-install-space={s.id}
                                class={`flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start transition-colors ${
                                  on() ? 'bg-primary/15 ring-1 ring-inset ring-primary/30' : 'hover:bg-muted/50'
                                }`}
                                onClick={() => setSpaceId(s.id)}
                                onDblClick={() => {
                                  setSpaceId(s.id);
                                  next();
                                }}
                              >
                                <SpaceIcon space={s} class="size-9" />
                                <span class="min-w-0 flex-1">
                                  <span class="block truncate text-sm font-medium text-foreground">{s.name}</span>
                                  <Show when={s.hosted_on}>
                                    <span class="block truncate text-xs text-muted-foreground">{t('space.hostedOn', { domain: s.hosted_on! })}</span>
                                  </Show>
                                </span>
                                <span
                                  class={`flex size-4 shrink-0 items-center justify-center rounded-full border-2 ${on() ? 'border-primary' : 'border-muted-foreground/50'}`}
                                  aria-hidden="true"
                                >
                                  <Show when={on()}>
                                    <span class="size-2 rounded-full bg-primary" />
                                  </Show>
                                </span>
                              </button>
                            );
                          }}
                        </For>
                      </div>
                    </Show>
                    <p class="mt-2 text-xs text-muted-foreground">{t('oauth.requiresManage')}</p>
                  </Show>
                </Show>

                {/* 2. With what. */}
                <Show when={step() === 'permissions'}>
                  <Show when={target()}>
                    {(s) => (
                      <div class="mb-3 flex items-center gap-2 rounded-lg bg-muted/30 px-2.5 py-2">
                        <SpaceIcon space={s()} class="size-6 text-[9px]" />
                        <span class="min-w-0 truncate text-sm text-foreground">{s().name}</span>
                      </div>
                    )}
                  </Show>
                  <p class={appSectionLabel}>{t('oauth.permissionsTitle', { bot: botName() })}</p>
                  <p class="mt-1 text-xs text-muted-foreground">{t('oauth.permissionsHint')}</p>
                  <ul class="mt-3 max-h-64 space-y-2 overflow-y-auto pe-1" data-bot-install-permissions>
                    <For each={requestedRows()}>
                      {(r) => (
                        <li>
                          <Checkbox
                            checked={hasPerm(granted(), r.bit)}
                            disabled={!canGrant(r.bit) || busy()}
                            onChange={(v) => setGranted((cur) => togglePerm(cur, r.bit, v))}
                            label={r.label}
                            description={canGrant(r.bit) ? r.description : t('oauth.cannotGrant')}
                          />
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>

                {/* 3. Added. */}
                <Show when={step() === 'done'}>
                  <div class="flex flex-col items-center text-center" data-bot-install-done>
                    <span class="mb-3 flex size-12 items-center justify-center rounded-full bg-success/15 text-success">
                      <Icon class="fa-solid fa-check text-xl" aria-hidden="true" />
                    </span>
                    <p class="text-sm text-muted-foreground">{t('botInstall.addedBody', { bot: botName(), space: target()?.name ?? '' })}</p>
                  </div>
                </Show>

                <Show when={error()}>
                  <p class="mt-3 text-sm text-destructive" role="alert">
                    {error()}
                  </p>
                </Show>

                <div class={`${appDialogActions} mt-5`}>
                  <Show when={step() === 'space'}>
                    <Button variant="ghost" onClick={close} disabled={busy()}>
                      {t('common.cancel')}
                    </Button>
                    <Show when={targets().length > 0}>
                      <Button onClick={next} disabled={!spaceId()} loading={busy()} data-bot-install-continue>
                        {requestedRows().length === 0 ? t('oauth.authorizeBot') : t('botInstall.continue')}
                      </Button>
                    </Show>
                  </Show>
                  <Show when={step() === 'permissions'}>
                    <Button variant="ghost" onClick={() => setStep('space')} disabled={busy() || locked()} class={locked() ? 'hidden' : ''}>
                      <Icon class="fa-solid fa-chevron-left text-xs rtl:rotate-180" aria-hidden="true" /> {t('common.back')}
                    </Button>
                    <Button onClick={() => void install()} loading={busy()} data-bot-install-add>
                      {t('oauth.authorizeBot')}
                    </Button>
                  </Show>
                  <Show when={step() === 'done'}>
                    <Button variant="ghost" onClick={close}>
                      {t('oauth.done')}
                    </Button>
                    <Button onClick={openSpace} data-bot-install-open-space>
                      {t('botInstall.goToSpace')}
                    </Button>
                  </Show>
                </div>
              </>
            )}
          </Show>
        </div>
      </ResponsiveDialog>
    </Show>
  );
};
