import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createMemo, Show } from 'solid-js';
import type { DecryptedMessage } from '../../stores/messages';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole } from '../../api/spaces';
import { formatSystemMessageText, getSenderDisplay } from './utils';
import { MessageAvatar } from './MessageAvatar';
import { ReplyReference } from './ReplyReference';
import { formatMessageTimestamp, formatTimeOfDay } from '../../lib/utils/datetime';
import { BRIDGES_LEARN_MORE } from '../../lib/bridgePlatforms';
import { t } from '../../i18n';

type SystemMessage = DecryptedMessage & { system_type: string; system_payload: string };

interface Tone {
  chip: string;
  badge: string;
  card: string;
}

const TONES = {
  emerald: {
    chip: 'bg-emerald-500/10 text-emerald-500 ring-emerald-500/20',
    badge: 'bg-emerald-500',
    card: 'border-emerald-500/20 bg-emerald-500/5',
  },
  rose: {
    chip: 'bg-rose-500/10 text-rose-500 ring-rose-500/20',
    badge: 'bg-rose-500',
    card: 'border-rose-500/20 bg-rose-500/5',
  },
  amber: {
    chip: 'bg-warning/10 text-warning ring-warning/20',
    badge: 'bg-warning',
    card: 'border-warning/20 bg-warning/5',
  },
  sky: {
    chip: 'bg-sky-500/10 text-sky-500 ring-sky-500/20',
    badge: 'bg-sky-500',
    card: 'border-sky-500/20 bg-sky-500/5',
  },
  primary: {
    chip: 'bg-primary/10 text-primary ring-primary/20',
    badge: 'bg-primary',
    card: 'border-primary/20 bg-primary/5',
  },
  neutral: {
    chip: 'bg-muted text-muted-foreground ring-border',
    badge: 'bg-muted-foreground',
    card: 'border-border/60 bg-muted/20',
  },
} satisfies Record<string, Tone>;

interface EventMeta {
  icon: string;
  tone: Tone;
  avatar: boolean;
}

function payloadOf(msg: SystemMessage): Record<string, string> {
  try {
    return JSON.parse(msg.system_payload || '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

function metaFor(msg: SystemMessage, payload: Record<string, string>): EventMeta {
  const icon = (name: string, tone: Tone, avatar = false): EventMeta => ({ icon: name, tone, avatar });
  switch (msg.system_type) {
    case 'member_added':
      return icon('fa-user-plus', TONES.emerald, true);
    case 'member_removed':
      return icon('fa-user-minus', TONES.rose, true);
    case 'member_left':
      return icon('fa-arrow-right-from-bracket', TONES.neutral, true);
    case 'space_member_join':
      return icon('fa-arrow-right-to-bracket', TONES.emerald, true);
    case 'space_member_leave':
      return payload.how === 'kicked'
        ? icon('fa-user-slash', TONES.rose, true)
        : payload.how === 'banned'
          ? icon('fa-ban', TONES.rose, true)
          : icon('fa-arrow-right-from-bracket', TONES.neutral, true);
    case 'space_birthday':
      return icon('fa-cake-candles', TONES.amber, true);
    case 'message_pinned':
      return icon('fa-thumbtack', TONES.primary);
    case 'room_followed':
      return icon('fa-bullhorn', TONES.primary, true);
    case 'thread_created':
      return icon('fa-comments', TONES.sky);
    case 'thread_renamed':
    case 'room_renamed':
      return icon('fa-pen', TONES.sky);
    case 'call_started':
      return icon('fa-phone', TONES.emerald);
    case 'call_ended':
      return icon('fa-phone-slash', TONES.neutral);
    case 'bridge_created':
      return icon('fa-bridge', TONES.sky, !!payload.actor_id);
    case 'bridge_deleted':
      return icon('fa-bridge-circle-xmark', TONES.neutral, !!payload.actor_id);
    default:
      return icon('fa-circle-info', TONES.neutral);
  }
}

export interface SystemMessageRowProps {
  msg: SystemMessage;
  participants?: RoomParticipant[];
  spaceRoles?: SpaceRole[];
  currentUserId?: string;
  messages?: DecryptedMessage[];
  roomId?: string;
  onOpenProfile?: (userId: string, anchor: HTMLElement) => void;
  onOpenMenu?: (userId: string, e: MouseEvent) => void;
  onContextMenu?: (e: MouseEvent) => void;
}

export const SystemMessageRow: Component<SystemMessageRowProps> = (props) => {
  const payload = createMemo(() => payloadOf(props.msg));
  const meta = createMemo(() => metaFor(props.msg, payload()));
  const text = createMemo(() => formatSystemMessageText(props.msg, props.participants, props.currentUserId));
  const personId = createMemo(() => {
    const p = payload();
    return p.user_id || p.actor_id || (props.msg.sender_id !== '0' ? props.msg.sender_id : undefined);
  });
  const person = createMemo(() => {
    const id = personId();
    return id ? getSenderDisplay(id, props.participants, props.currentUserId) : null;
  });
  const threadStarterId = createMemo(() => {
    if (props.msg.system_type !== 'thread_created') return undefined;
    const threadId = payload().thread_id;
    return threadId && props.messages?.some((m) => m.id === threadId) ? threadId : undefined;
  });
  const label = createMemo(() => {
    const full = text();
    const name = person()?.name;
    if (!name || !personId() || (!props.onOpenProfile && !props.onOpenMenu)) {
      return { before: full, name: '', after: '' };
    }
    const at = full.indexOf(name);
    if (at < 0) return { before: full, name: '', after: '' };
    return { before: full.slice(0, at), name, after: full.slice(at + name.length) };
  });
  const created = createMemo(() => new Date(props.msg.created_at));

  function openProfile(anchor: HTMLElement) {
    const id = personId();
    if (id) props.onOpenProfile?.(id, anchor);
  }

  function openMenu(e: MouseEvent) {
    const id = personId();
    if (id) props.onOpenMenu?.(id, e);
  }

  const emphasized = () =>
    props.msg.system_type === 'space_birthday' ||
    props.msg.system_type === 'bridge_created' ||
    props.msg.system_type === 'bridge_deleted';

  return (
    <div
      data-msg-id={props.msg.id}
      data-avatar-hover
      class={
        emphasized()
          ? `app-system-message my-1.5 rounded-xl border ${meta().tone.card}`
          : 'app-system-message -mx-2 my-0.5 rounded-md transition-colors md:hover:bg-muted/35'
      }
      onContextMenu={(e) => props.onContextMenu?.(e)}
    >
      <Show when={threadStarterId()}>
        {(threadId) => (
          <div class="px-3 pt-2">
            <ReplyReference
              replyToId={threadId()}
              roomId={props.roomId}
              messages={props.messages ?? []}
              participants={props.participants}
              spaceRoles={props.spaceRoles}
              currentUserId={props.currentUserId}
            />
          </div>
        )}
      </Show>
      <div class={`flex items-center gap-3 ${emphasized() ? 'px-3 py-2' : 'px-2 py-1.5'}`}>
        <div class={`flex shrink-0 items-center justify-center ${emphasized() ? 'w-8' : 'w-10'}`}>
          <Show
            when={meta().avatar}
            fallback={
              <span class={`flex size-6 shrink-0 items-center justify-center rounded-full ring-1 ring-inset ${meta().tone.chip}`}>
                <Icon class={`fa-solid ${meta().icon} text-[10px]`} aria-hidden="true" />
              </span>
            }
          >
            <span class="relative shrink-0">
              <MessageAvatar name={person()?.name ?? '?'} avatar={person()?.avatar} user={person()} class="size-6 text-[10px]" />
              <Show when={personId()}>
                <button
                  type="button"
                  class="absolute inset-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={person()?.name}
                  onClick={(e) => {
                    e.stopPropagation();
                    openProfile(e.currentTarget);
                  }}
                  onContextMenu={openMenu}
                />
              </Show>
              <span
                class={`absolute -bottom-0.5 -end-1 flex size-3.5 items-center justify-center rounded-full ring-2 ring-background ${meta().tone.badge}`}
              >
                <Icon class={`fa-solid ${meta().icon} text-[6px] text-white`} aria-hidden="true" />
              </span>
            </span>
          </Show>
        </div>
        <p class="min-w-0 flex-1 text-[13px] leading-snug text-muted-foreground">
          {label().before}
          <Show when={label().name}>
            {(name) => (
              <button
                type="button"
                class="rounded font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={(e) => {
                  e.stopPropagation();
                  openProfile(e.currentTarget);
                }}
                onContextMenu={openMenu}
              >
                {name()}
              </button>
            )}
          </Show>
          {label().after}
          {/* A bridge's notice links to what bridges do with messages and how to opt out. */}
          <Show when={props.msg.system_type === 'bridge_created' || props.msg.system_type === 'bridge_deleted'}>
            {' '}
            <a
              href={BRIDGES_LEARN_MORE}
              target="_blank"
              rel="noopener"
              class="whitespace-nowrap font-medium text-primary hover:underline"
              data-bridge-learn-more
            >
              {t('bridges.learnMore')}
            </a>
          </Show>
          <time
            class="ms-2 inline-block align-baseline text-[11px] tabular-nums text-muted-foreground/65"
            datetime={props.msg.created_at}
            title={formatMessageTimestamp(created())}
          >
            {formatTimeOfDay(created())}
          </time>
        </p>
      </div>
    </div>
  );
};
