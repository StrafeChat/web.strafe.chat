import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createMemo, Show } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { auth } from '../../stores/auth';
import { acceptIncomingCall, declineIncomingCall, voice } from '../../stores/voice';
import { rooms, roomDisplayName } from '../../stores/rooms';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { zLayer } from '../../theme/appChrome';
import { t } from '../../i18n';

/** Rings while someone calls this account; accept joins the call and opens the room. */
export const IncomingCallModal: Component = () => {
  const navigate = useNavigate();
  const inc = () => voice.incoming;
  const room = createMemo(() => rooms.rooms.find((r) => r.id === inc()?.roomId));
  const caller = createMemo(() => room()?.participants?.find((p) => p.id === inc()?.startedBy));
  const callerName = () => caller()?.display_name || caller()?.username || t('common.someone');
  const isGroup = () => room()?.type === 2;
  const roomName = () => (room() && auth.user?.id ? roomDisplayName(room()!, auth.user.id) : '');

  async function accept(video: boolean) {
    const rid = inc()?.roomId;
    await acceptIncomingCall(video).catch((err) => console.error('Accept call failed:', err));
    if (rid) navigate(`/rooms/${rid}`);
  }

  return (
    <Show when={inc()}>
      <ResponsiveDialog
        size="sm"
        zClass={zLayer.critical}
        onClose={() => void declineIncomingCall()}
        centered
        labelledBy="incoming-call-title"
      >
        <div class="flex flex-col items-center gap-5 py-2 text-center" data-incoming-call>
          <span class="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-muted/50 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
            <Icon class="fa-solid fa-lock text-[9px] text-primary" aria-hidden="true" />
            <span>{t('voice.e2ee')}</span>
          </span>

          <div class="relative flex items-center justify-center py-2">
            <span
              class="pointer-events-none absolute -inset-3 rounded-full border border-primary/30 motion-safe:animate-ping"
              style={{ 'animation-duration': '2s' }}
              aria-hidden="true"
            />
            <span
              class="pointer-events-none absolute -inset-1 rounded-full bg-primary/20 blur-md"
              aria-hidden="true"
            />
            <MessageAvatar
              name={callerName()}
              avatar={caller()?.avatar}
              user={caller() ?? inc()?.startedBy}
              class="relative size-24 text-3xl shadow-2xl shadow-black/50 ring-2 ring-primary/50"
            />
          </div>

          <div class="space-y-1">
            <h2 id="incoming-call-title" class="text-xl font-semibold tracking-tight text-foreground">
              {callerName()}
            </h2>
            <p class="text-sm text-muted-foreground">
              {isGroup() ? t('voice.incoming.group', { name: callerName(), room: roomName() }) : t('voice.incoming.title')}
            </p>
          </div>

          <div class="flex w-full items-center justify-center gap-4 pt-1">
            <div class="flex flex-col items-center gap-1.5">
              <button
                type="button"
                class="flex size-14 items-center justify-center rounded-full bg-destructive text-lg text-white shadow-lg shadow-destructive/30 transition-all hover:bg-destructive/90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={t('voice.incoming.decline')}
                onClick={() => void declineIncomingCall()}
              >
                <Icon class="fa-solid fa-phone-slash" aria-hidden="true" />
              </button>
              <span class="text-xs font-medium text-muted-foreground">{t('voice.incoming.decline')}</span>
            </div>

            <div class="flex flex-col items-center gap-1.5">
              <button
                type="button"
                class="flex size-14 items-center justify-center rounded-full border border-white/15 bg-card/80 text-lg text-foreground shadow-lg shadow-black/30 transition-all hover:bg-accent active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={t('voice.incoming.acceptVideo')}
                onClick={() => void accept(true)}
              >
                <Icon class="fa-solid fa-video" aria-hidden="true" />
              </button>
              <span class="text-xs font-medium text-muted-foreground">{t('voice.dockCamera')}</span>
            </div>

            <div class="flex flex-col items-center gap-1.5">
              <button
                type="button"
                class="flex size-14 items-center justify-center rounded-full bg-status-online text-lg text-white shadow-lg shadow-status-online/30 transition-all hover:brightness-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={t('voice.incoming.accept')}
                onClick={() => void accept(false)}
              >
                <Icon class="fa-solid fa-phone" aria-hidden="true" />
              </button>
              <span class="text-xs font-medium text-muted-foreground">{t('voice.incoming.accept')}</span>
            </div>
          </div>
        </div>
      </ResponsiveDialog>
    </Show>
  );
};
