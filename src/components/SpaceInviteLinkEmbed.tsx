import type { Component } from 'solid-js';
import { createEffect, createSignal, on, onCleanup, Show, untrack } from 'solid-js';
import { A, useNavigate } from '@solidjs/router';
import { getInvitePreview, joinSpaceByInvite, type InvitePreview } from '../api/spaces';
import { spaceRef } from '../api/banAppeals';
import { ageKeepsOut } from '../stores/ageRestricted';
import { auth } from '../stores/auth';
import { explainBannedJoin } from '../stores/banAppeal';
import { spaces, addOrUpdateSpace } from '../stores/spaces';
import { Button } from './ui/Button';
import { t } from '../i18n';
import { OfficialSpaceBadge } from './OfficialSpaceBadge';
import { JoinRule } from './JoinRule';
import { instance } from '../stores/instance';
import { translateCaughtApiError } from '../lib/formatApiError';

type PreviewState = { state: 'pending' | 'errored'; data?: undefined } | { state: 'ready'; data: InvitePreview };

/**
 * Invite previews by code, shared by every card. A message's card is rebuilt each time its room
 * opens, and fetching again swapped a skeleton of one height for a card of another under the
 * reader every visit; known codes now render in their first frame. Kept for five minutes, so
 * a revoked or edited invite is noticed soon enough.
 */
const PREVIEW_TTL_MS = 5 * 60_000;
const previewCache = new Map<string, { at: number; value: PreviewState }>();
const previewInFlight = new Map<string, Promise<PreviewState>>();

function cachedPreview(code: string): PreviewState | undefined {
  const hit = previewCache.get(code);
  return hit && Date.now() - hit.at < PREVIEW_TTL_MS ? hit.value : undefined;
}

function loadPreview(code: string): Promise<PreviewState> {
  const pending = previewInFlight.get(code);
  if (pending) return pending;
  const p = (code ? getInvitePreview(code) : Promise.reject(new Error('no code')))
    .then((data): PreviewState => ({ state: 'ready', data }))
    .catch((): PreviewState => ({ state: 'errored' }))
    .then((value) => {
      previewCache.set(code, { at: Date.now(), value });
      if (previewCache.size > 200) previewCache.delete(previewCache.keys().next().value!);
      previewInFlight.delete(code);
      return value;
    });
  previewInFlight.set(code, p);
  return p;
}

export interface SpaceInviteLinkEmbedProps {
  code: string;
  /** Small preview for profile summaries; message cards keep their full layout. */
  compact?: boolean;
}

export const SpaceInviteLinkEmbed: Component<SpaceInviteLinkEmbedProps> = (props) => {
  const navigate = useNavigate();
  const [joining, setJoining] = createSignal(false);
  const [joinError, setJoinError] = createSignal('');

  const [preview, setPreview] = createSignal<PreviewState>(untrack(() => cachedPreview(props.code) ?? { state: 'pending' }));
  createEffect(
    on(
      () => props.code,
      (code) => {
        const known = cachedPreview(code);
        setPreview(known ?? { state: 'pending' });
        if (known) return;
        let live = true;
        void loadPreview(code).then((next) => {
          if (live) setPreview(next);
        });
        onCleanup(() => {
          live = false;
        });
      },
    ),
  );

  const isMember = (spaceId: string) => spaces.spaces.some((s) => s.id === spaceId);

  async function handleJoin(code: string) {
    setJoinError('');
    setJoining(true);
    try {
      const space = await joinSpaceByInvite(code);
      addOrUpdateSpace(space);
      navigate(`/spaces/${space.id}`);
    } catch (err) {
      const space = preview().data?.space;
      if (space && (await explainBannedJoin(err, spaceRef(space), space.name))) return;
      setJoinError(translateCaughtApiError(err, t)[0] ?? t('invite.joinFailed'));
    } finally {
      setJoining(false);
    }
  }

  return (
    <div class="block max-w-md w-full rounded-xl border border-border bg-card overflow-hidden text-start">
      <Show when={preview().state === 'pending'}>
        <div class={`${props.compact ? 'p-3' : 'p-4'} space-y-3 animate-pulse`}>
          <Show when={!props.compact}><div class="h-20 rounded-lg bg-muted" /></Show>
          <div class="flex gap-3 items-start">
            <div class={`${props.compact ? 'size-9' : 'size-16'} shrink-0 rounded-xl bg-muted`} />
            <div class="flex-1 flex flex-col gap-2 pt-0.5">
              <div class="h-4 w-2/3 rounded bg-muted" />
              <div class="h-3 w-1/2 rounded bg-muted" />
            </div>
          </div>
          <Show when={!props.compact}><div class="h-10 rounded-md bg-muted" /></Show>
        </div>
      </Show>
      <Show when={preview().state === 'errored'}>
        <div class="p-4 text-sm text-muted-foreground">
          <p class="text-foreground font-medium">{t('invite.invalidTitle')}</p>
          <p class="mt-1">{t('invite.invalidShort')}</p>
          <A
            href={`/invite/${props.code}`}
            class="mt-2 inline-block text-primary text-sm underline underline-offset-2"
          >
            {t('invite.openPage')}
          </A>
        </div>
      </Show>
      <Show when={preview().data} keyed>
        {(data) => {
          const d = data;
          const space = d.space;
          const banner = space.banner?.trim();
          const icon = space.icon?.trim();
          const acronym = space.name_acronym || space.name?.slice(0, 2).toUpperCase() || '?';
          const member = () => isMember(space.id);
          const host = () => space.federation?.origin_domain || instance.domain;
          const closed = () => (!!d.closed || (!!space.age_restricted && ageKeepsOut())) && !member();

          return (
            <>
              <Show when={props.compact}>
                <div class="flex items-center gap-2.5 p-3" data-compact-invite>
                  <div class="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-xs font-bold text-primary">
                    <Show when={icon} fallback={<span aria-hidden="true">{acronym}</span>}><img src={icon!} alt="" class="size-full object-cover" /></Show>
                  </div>
                  <div class="min-w-0 flex-1">
                    <h3 class="flex items-center gap-1 text-sm font-semibold text-foreground"><span class="truncate" title={space.name}>{space.name}</span><Show when={space.official}><OfficialSpaceBadge /></Show></h3>
                    <Show when={d.inviter?.display_name}><p class="truncate text-xs text-muted-foreground">{t('invite.invitedBy', { name: d.inviter!.display_name })}</p></Show>
                  </div>
                  <Show when={auth.token} fallback={<A href={`/login?redirect=${encodeURIComponent(`/invite/${props.code}`)}`} class="shrink-0"><Button size="sm">{t('invite.logIn')}</Button></A>}>
                    <Button size="sm" class="shrink-0" disabled={joining() || closed()} onClick={() => member() ? navigate(`/spaces/${space.id}`) : handleJoin(props.code)}>
                      {joining() ? t('invite.joining') : member() ? t('invite.goToSpace') : t('invite.joinSpace')}
                    </Button>
                  </Show>
                </div>
                <JoinRule space={space} host={host()} class="px-3 pb-3" />
                <Show when={joinError()}><p class="px-3 pb-3 text-xs text-destructive">{joinError()}</p></Show>
              </Show>
              <Show when={!props.compact}>
              <Show when={banner}>
                <div
                  class="h-24 w-full bg-muted bg-cover bg-center"
                  style={{ 'background-image': `url(${banner})` }}
                  role="img"
                  aria-label=""
                />
              </Show>
              <div class="px-4 pb-3 pt-4">
                <div class="flex gap-3 items-start">
                  <div
                    class={`size-16 shrink-0 self-start rounded-xl border-2 border-card bg-muted overflow-hidden flex items-center justify-center text-xl font-bold text-primary ${
                      banner ? 'shadow-sm' : ''
                    }`}
                  >
                    <Show when={icon} fallback={<span aria-hidden>{acronym}</span>}>
                      <img src={icon!} alt="" class="size-full object-cover" />
                    </Show>
                  </div>
                  <div class="min-w-0 flex-1 flex flex-col gap-1 pt-0.5">
                    <h3 class="flex min-w-0 items-center gap-1.5 font-semibold text-foreground leading-snug">
                      <span class="truncate">{space.name}</span>
                      <Show when={space.official}>
                        <OfficialSpaceBadge />
                      </Show>
                    </h3>
                    <Show when={space.max_members > 0}>
                      <p class="text-xs text-muted-foreground leading-snug">
                        {t('invite.upToMembers', { count: space.max_members })}
                      </p>
                    </Show>
                    <Show when={d.inviter?.display_name}>
                      <p class="text-xs text-muted-foreground leading-snug">
                        {t('invite.invitedBy', { name: d.inviter!.display_name })}
                      </p>
                    </Show>
                    <Show when={space.federation?.origin_domain}>
                      {(domain) => (
                        <p class="text-xs text-muted-foreground leading-snug">{t('space.hostedOn', { domain: domain() })}</p>
                      )}
                    </Show>
                    <JoinRule space={space} host={host()} />
                  </div>
                </div>
              </div>
              <div class="px-4 pb-4 pt-0 border-t border-border space-y-2">
                <Show when={joinError()}>
                  <p class="text-sm text-destructive pt-2">{joinError()}</p>
                </Show>
                <Show
                  when={auth.token}
                  fallback={
                    <div class="pt-3 space-y-2">
                      <p class="text-sm text-muted-foreground">{t('invite.logInToJoin')}</p>
                      <A
                        href={`/login?redirect=${encodeURIComponent(`/invite/${props.code}`)}`}
                      >
                        <Button class="w-full" size="md">
                          {t('invite.logIn')}
                        </Button>
                      </A>
                    </div>
                  }
                >
                  <div class="pt-3">
                    <Show
                      when={member()}
                      fallback={
                        <Button
                          class="w-full"
                          size="md"
                          disabled={joining() || closed()}
                          onClick={() => handleJoin(props.code)}
                        >
                          {joining() ? t('invite.joining') : t('invite.joinSpace')}
                        </Button>
                      }
                    >
                      <Button
                        class="w-full"
                        size="md"
                        onClick={() => navigate(`/spaces/${space.id}`)}
                      >
                        {t('invite.goToSpace')}
                      </Button>
                    </Show>
                  </div>
                </Show>
              </div>
              </Show>
            </>
          );
        }}
      </Show>
    </div>
  );
};
