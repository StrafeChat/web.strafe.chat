import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createEffect, createMemo, createSignal, on } from 'solid-js';
import type { DecryptedMessage } from '../../stores/messages';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole } from '../../api/spaces';
import { appActivityRail, appSectionLabel, zLayer } from '../../theme/appChrome';
import { hasSideArea } from '../../stores/mobileShellLayout';
import { IconButton } from '../ui/IconButton';
import { getMessageBodyText, getMessageSenderDisplay, getSenderDisplay } from '../messageList';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { MessageBody } from '../messageList/MessageBody';
import { MessageAttachments } from '../messageList/MessageAttachments';
import { MessageEmbeds } from '../messageList/MessageEmbed';
import { attachmentsBesideEmbeds } from '../../lib/embeds/messageEmbeds';
import { settings } from '../../stores/settings';
import {
  isEmptyQuery,
  parseSearchQuery,
  searchRoomMessages,
  searchSpaceMessages,
  type SearchChannel,
  type SearchMatch,
} from '../../lib/messageSearch';
import { auth } from '../../stores/auth';
import { openUserProfilePopover } from '../../stores/userProfilePopover';
import { popoverSubjectFromSender } from '../../lib/userProfilePopoverHelpers';
import { formatMessageTimestamp } from '../../lib/utils/datetime';
import { MediaCover } from '../AgeRestricted';
import { coversMedia } from '../../stores/ageRestricted';
import { roomGate } from '../../stores/roomGates';
import { spaces } from '../../stores/spaces';
import { t } from '../../i18n';

export interface RoomSearchPanelProps {
  /** Set for a space: the search spans every channel of it the user can read. */
  spaceId?: string;
  /** The conversation currently on screen - the only one searched outside a space, and
   * the one whose local history is searched when it's E2EE. */
  roomId: string;
  /** Raw query text as submitted from the header search box. */
  query: string;
  participants?: RoomParticipant[];
  /** Space channels, for `in:` and for labelling which channel a hit came from. */
  channels?: SearchChannel[];
  spaceRoles?: SpaceRole[];
  /** True when roomId is end-to-end encrypted, so the server cannot search it. */
  roomE2EE?: boolean;
  onClose: () => void;
  onSelectMessage: (messageId: string, roomId: string) => void;
}

/** Discord-style results column: the query is built in the header search box, this only
 * renders what came back - as real messages, the same way the chat does. */
export const RoomSearchPanel: Component<RoomSearchPanelProps> = (props) => {
  // A bot's embeds, while the reader keeps them on. Only a message read in the clear resolves any.
  const embedsOf = (msg: DecryptedMessage) => (settings.botEmbeds !== false ? (msg.embeds ?? []) : []);
  const [loading, setLoading] = createSignal(false);
  const [results, setResults] = createSignal<SearchMatch[]>([]);
  const [hasMore, setHasMore] = createSignal(false);
  const [localOnly, setLocalOnly] = createSignal(false);
  const [encryptedRooms, setEncryptedRooms] = createSignal(0);
  const [searched, setSearched] = createSignal(false);
  const [problem, setProblem] = createSignal<'failed' | 'ambiguousRoom'>();
  let nextBefore: string | undefined;
  let requestId = 0;

  const currentUserId = () => auth.user?.id;
  const roomOf = (roomId: string) => spaces.spaceRoomsBySpaceId[props.spaceId ?? '']?.find((r) => r.id === roomId);
  const channelName = (roomId: string) =>
    props.channels?.find((c) => c.id === roomId)?.name || t('space.defaultRoom');

  async function runSearch(before?: string) {
    const text = props.query.trim();
    const query = parseSearchQuery(text, { people: props.participants ?? [], channels: props.channels });
    if (!text || isEmptyQuery(query) || query.ambiguousRoom) {
      requestId++;
      setResults([]);
      setHasMore(false);
      setSearched(!!query.ambiguousRoom);
      setLoading(false);
      setLocalOnly(false);
      setEncryptedRooms(0);
      setProblem(query.ambiguousRoom ? 'ambiguousRoom' : undefined);
      return;
    }
    const myRequest = ++requestId;
    setLoading(true);
    setProblem(undefined);
    try {
      const outcome = props.spaceId
        ? await searchSpaceMessages(props.spaceId, query, before, props.roomE2EE ? props.roomId : undefined)
        : await searchRoomMessages(props.roomId, query, before);
      if (myRequest !== requestId) return; // a newer search superseded this one
      setResults((prev) => (before ? [...prev, ...outcome.matches] : outcome.matches));
      setHasMore(outcome.hasMore);
      setLocalOnly(outcome.localOnly);
      setEncryptedRooms(outcome.encryptedRooms ?? 0);
      nextBefore = outcome.nextBefore;
      setSearched(true);
    } catch (err) {
      console.error('Search failed:', err);
      if (myRequest === requestId) {
        setProblem('failed');
        setSearched(true);
        if (!before) setResults([]);
      }
    } finally {
      if (myRequest === requestId) setLoading(false);
    }
  }

  // The header box submits (Enter); this panel just reacts to whatever query it was handed.
  createEffect(on(() => [props.query, props.roomId, props.spaceId] as const, () => void runSearch()));

  const grouped = createMemo(() => {
    const list = results();
    if (!props.spaceId) return [{ roomId: props.roomId, matches: list, showHeader: false }];
    const out: { roomId: string; matches: SearchMatch[]; showHeader: boolean }[] = [];
    for (const m of list) {
      const last = out[out.length - 1];
      if (last && last.roomId === m.roomId) last.matches.push(m);
      else out.push({ roomId: m.roomId, matches: [m], showHeader: true });
    }
    return out;
  });

  function openMentionProfile(userId: string, anchor: HTMLElement) {
    const s = getSenderDisplay(userId, props.participants, currentUserId());
    openUserProfilePopover({
      anchor,
      subject: popoverSubjectFromSender(s, {
        participant: props.participants?.find((x) => x.id === userId),
        spaceRoles: props.spaceRoles,
        spaceId: props.spaceId,
      }),
      currentUserId: currentUserId(),
    });
  }

  function pick(messageId: string, roomId: string) {
    props.onSelectMessage(messageId, roomId);
    if (!hasSideArea()) props.onClose();
  }

  const countLabel = () =>
    hasMore()
      ? t('room.search.resultsMore', { count: results().length })
      : t('room.search.results', { count: results().length });

  return (
    // A phone has no room beside the messages, so results cover them, under the room header
    // (absolute, not fixed: the phone pager's transform would make `fixed` span both of its
    // panels). Picking one closes them to show the message in place. A tablet held upright has
    // no column to spare either, so there they slide over the chat's edge.
    <aside
      class={`absolute inset-0 ${zLayer.drawer} flex flex-col overflow-hidden max-md:!bg-background max-md:border-l-0 md:start-auto md:w-[22rem] md:shadow-2xl md:shadow-black/40 lg:static lg:z-auto lg:shrink-0 lg:shadow-none xl:w-[26rem] ${appActivityRail}`}
      aria-label={t('room.searchMessages')}
    >
      <div class="flex shrink-0 items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
        <h2 class="truncate text-sm font-semibold text-foreground">
          <Show when={searched()} fallback={t('common.search')}>
            {countLabel()}
          </Show>
        </h2>
        <IconButton size="sm" icon="fa-solid fa-xmark" label={t('room.search.close')} onClick={props.onClose} />
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <Show
          when={searched()}
          fallback={
            <p class="px-1 text-xs leading-relaxed text-muted-foreground">
              {t('room.search.hint')}
              <span class="mt-2 block text-[11px] text-muted-foreground/80">{t('room.search.operatorHint')}</span>
            </p>
          }
        >
          <Show when={localOnly()}>
            <p class="mb-2 flex items-start gap-1.5 rounded-lg bg-muted/30 px-2 py-1.5 text-[10px] leading-snug text-muted-foreground">
              <Icon class="fa-solid fa-lock mt-0.5 text-[9px]" aria-hidden="true" />
              {t('room.search.e2eeNote')}
            </p>
          </Show>
          <Show when={encryptedRooms() > 0}>
            <p class="mb-2 flex items-start gap-1.5 rounded-lg bg-muted/30 px-2 py-1.5 text-[10px] leading-snug text-muted-foreground">
              <Icon class="fa-solid fa-lock mt-0.5 text-[9px]" aria-hidden="true" />
              {t('room.search.encryptedRooms', { count: encryptedRooms() })}
            </p>
          </Show>
          <Show when={problem()}>
            <p class="mb-2 text-xs text-destructive">{problem() === 'ambiguousRoom' ? t('room.search.ambiguousRoom') : t('room.search.failed')}</p>
          </Show>
          <Show when={results().length === 0 && !loading() && !problem()}>
            <p class="px-1 text-xs text-muted-foreground">{t('room.search.none')}</p>
          </Show>

          <For each={grouped()}>
            {(group) => (
              <section class="mb-3">
                <Show when={group.showHeader}>
                  <h3 class={`${appSectionLabel} mb-1.5 flex items-center gap-1.5 px-1`}>
                    <Icon class="fa-solid fa-hashtag text-[10px]" aria-hidden="true" />
                    <span class="truncate normal-case tracking-normal text-[12px] text-foreground">
                      {channelName(group.roomId)}
                    </span>
                  </h3>
                </Show>
                <div class="space-y-2">
                  <For each={group.matches}>
                    {(hit) => {
                      const msg = hit.message;
                      const sender = () => getMessageSenderDisplay(msg, props.participants, currentUserId());
                      return (
                        <MediaCover.Provider value={() => coversMedia(props.spaceId, roomOf(hit.roomId))}>
                        <div
                          role="button"
                          tabIndex={0}
                          class="group/hit relative flex w-full gap-2.5 rounded-xl border border-border/80 bg-card/50 px-3 py-2.5 text-start transition-colors hover:bg-card/80"
                          onClick={() => pick(msg.id, hit.roomId)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              pick(msg.id, hit.roomId);
                            }
                          }}
                        >
                          <MessageAvatar
                            name={sender().name}
                            avatar={sender().avatar}
                            user={sender()}
                            class="size-8 shrink-0 text-[11px]"
                          />
                          <div class="min-w-0 flex-1">
                            <div class="mb-0.5 flex items-baseline justify-between gap-2 pe-10">
                              <span class="truncate text-[13px] font-semibold text-foreground">{sender().name}</span>
                              <span class="shrink-0 text-[11px] text-muted-foreground">
                                {formatMessageTimestamp(new Date(msg.created_at))}
                              </span>
                            </div>
                            <Show
                              when={!roomGate(props.spaceId, roomOf(hit.roomId))}
                              fallback={<p class="text-[13px] italic text-muted-foreground" data-search-gated>{t('spoiler.searchHidden')}</p>}
                            >
                              <div class="text-[13px] leading-relaxed text-foreground/90">
                                <MessageBody
                                  text={getMessageBodyText(msg)}
                                  participants={props.participants}
                                  spaceRoles={props.spaceRoles}
                                  onMentionClick={openMentionProfile}
                                />
                              </div>
                              <Show when={attachmentsBesideEmbeds(msg.attachments ?? [], embedsOf(msg)).length}>
                                <MessageAttachments attachments={attachmentsBesideEmbeds(msg.attachments ?? [], embedsOf(msg))} />
                              </Show>
                              <Show when={embedsOf(msg).length}>
                                <MessageEmbeds
                                  embeds={embedsOf(msg)}
                                  participants={props.participants}
                                  spaceRoles={props.spaceRoles}
                                  onMentionClick={openMentionProfile}
                                />
                              </Show>
                            </Show>
                          </div>
                          <span class="pointer-events-none absolute end-2 top-2 rounded-md bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary opacity-0 transition-opacity group-hover/hit:opacity-100">
                            {t('room.search.jump')}
                          </span>
                        </div>
                        </MediaCover.Provider>
                      );
                    }}
                  </For>
                </div>
              </section>
            )}
          </For>

          <Show when={hasMore()}>
            <button
              type="button"
              class="mt-1 w-full rounded-lg border border-border/70 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent/50"
              disabled={loading()}
              onClick={() => void runSearch(nextBefore)}
            >
              {loading() ? t('common.loading') : t('room.search.loadMore')}
            </button>
          </Show>
        </Show>
      </div>
    </aside>
  );
};
