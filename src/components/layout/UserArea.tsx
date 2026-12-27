import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { createSignal, Show, For, onCleanup, onMount, createEffect } from 'solid-js';
import { Portal } from 'solid-js/web';
import { auth } from '../../stores/auth';
import { presence, setOwnStatus, setUserPresence, type UserPresence } from '../../stores/presence';
import { PresenceIcon, PresenceBadge } from '../PresenceDot';
import { patchMe } from '../../api/users';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { openUserSettings } from '../../stores/userSettingsModal';
import { appMenuPopover, appUserDock, zLayer } from '../../theme/appChrome';
import { IconButton } from '../ui/IconButton';
import { Button } from '../ui/Button';
import { inputBaseClass } from '../ui/Input';
import { instance } from '../../stores/instance';
import { inAudience, setScreenShareEnabled, toggleDeafen, toggleMute, voice } from '../../stores/voice';
import { openScreenShareDialog } from '../voice/ScreenShareDialog';
import { voicePermsFor } from '../../lib/voice/perms';
import type { Activity } from '../../lib/activity';
import { t } from '../../i18n';
import { isDesktop } from '../../desktop/env';
import { DesktopAccountSection } from '../desktop/AccountSwitcher';
import { OwnNowPlaying, StatusLine } from '../ActivityStatus';

const STATUS_OPTIONS: { id: UserPresence['status']; labelKey: string }[] = [
  { id: 'online', labelKey: 'presence.online' },
  { id: 'idle', labelKey: 'presence.idle' },
  { id: 'dnd', labelKey: 'presence.dnd' },
  { id: 'invisible', labelKey: 'presence.invisible' },
];

/** Label for a presence status; an offline self reads as "Invisible" (that is what it means for you). */
function statusLabel(status: string | undefined): string {
  switch (status) {
    case 'online':
    case 'idle':
    case 'dnd':
    case 'invisible':
      return t(`presence.${status}`);
    default:
      return t('presence.invisible');
  }
}

/**
 * Stream the game you are playing into your call (Discord's button beside the game): opens the
 * same screen-share picker as the voice dock, under the same rules - the room's Video
 * permission, the call's encryption on, a browser that can capture. Out of a call it stays,
 * disabled, saying why; while sharing it stops.
 */
const StreamGameButton: Component<{ activity: Activity }> = (props) => {
  const s = () => voice.session;
  const inCall = () => s().status !== 'idle' && !!s().roomId;
  const allowed = () =>
    inCall() && voicePermsFor(auth.user?.id, s().spaceId ?? undefined, s().roomId ?? undefined).video;
  const ready = () => s().status !== 'connecting' && s().encrypted && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  const title = () => {
    if (!inCall()) return t('activity.streamJoinVoice');
    if (!allowed()) return t('activity.streamNotAllowed');
    if (s().screen) return t('voice.stopSharing');
    return t('activity.streamGame', { name: props.activity.name });
  };
  return (
    <IconButton
      size="sm"
      icon="fa-solid fa-display"
      label={title()}
      active={s().screen}
      disabled={!allowed() || !ready()}
      onClick={() => (s().screen ? void setScreenShareEnabled(false) : openScreenShareDialog())}
    />
  );
};

export const UserArea: Component = () => {
  const navigate = useNavigate();
  const [isHovering, setIsHovering] = createSignal(false);
  const [popoverOpen, setPopoverOpen] = createSignal(false);
  const [popoverPos, setPopoverPos] = createSignal<{ left: number; bottom: number } | null>(null);
  const popoverWidth = 300;
  const [customStatusDraft, setCustomStatusDraft] = createSignal('');
  const [statusMenuOpen, setStatusMenuOpen] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [statusError, setStatusError] = createSignal('');
  const [copiedField, setCopiedField] = createSignal<'username' | 'id' | null>(null);
  let copyTimer: number | undefined;
  let areaEl: HTMLDivElement | undefined;

  const userId = () => auth.user?.id ?? '';
  const p = () => (userId() ? presence.byUser[userId()] : undefined);
  const displayName = () => auth.user?.display_name || auth.user?.username || '';
  const username = () => auth.user?.username || '';

  // What you are playing, from your own entry: unlike everyone else's (activityOf), it stays
  // while you appear invisible - only others stop seeing it then.
  const playing = () => p()?.activities?.[0];

  function handleDocumentClick(e: MouseEvent) {
    const target = e.target as Node;
    if (popoverOpen() && !document.getElementById('user-popover')?.contains(target) && !areaEl?.contains(target)) {
      setPopoverOpen(false);
      setStatusMenuOpen(false);
    }
  }

  function flashCopied(field: 'username' | 'id') {
    setCopiedField(field);
    if (copyTimer !== undefined) window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => setCopiedField(null), 1500);
  }

  function copyUserId() {
    if (userId()) {
      void navigator.clipboard.writeText(userId()).then(() => flashCopied('id')).catch(() => {});
    }
  }

  function copyUsername() {
    void navigator.clipboard.writeText(username()).then(() => flashCopied('username')).catch(() => {});
  }

  /** Put back the presence we had before an optimistic change the server refused. Both fields
   * are written explicitly: the store merges, so a key left out would keep the failed value. */
  function rollBackPresence(prev: UserPresence | undefined) {
    if (!prev) return;
    setUserPresence(userId(), { status: prev.status, custom_status: prev.custom_status });
  }

  async function setStatus(status: UserPresence['status']) {
    setStatusMenuOpen(false);
    setStatusError('');
    setSaving(true);
    try {
      // Instant, except to or from invisible, which shows once the server has it (see
      // setOwnStatus); a failed save puts the old status back.
      await setOwnStatus(status);
    } catch (err) {
      console.error('Set status failed:', err);
      setStatusError(t('common.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function setCustomStatus() {
    const text = customStatusDraft().trim();
    const cur = p();
    const prev = cur ? { ...cur } : undefined;
    setUserPresence(userId(), {
      status: prev?.status ?? 'online',
      custom_status: text || undefined,
    });
    // Leave the saved text in the field. Emptying it here made the blur that follows Enter
    // look like a cleared status and wipe the one just set.
    setCustomStatusDraft(text);
    setStatusError('');
    setSaving(true);
    try {
      // Send the empty string to clear: the server reads "" as "no custom status", while an
      // undefined field is dropped from the JSON and the request is refused as empty.
      await patchMe({ presence: { custom_status: text } });
    } catch (err) {
      console.error('Set custom status failed:', err);
      rollBackPresence(prev);
      setCustomStatusDraft(prev?.custom_status ?? '');
      setStatusError(t('common.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  createEffect(() => {
    if (popoverOpen()) {
      setCustomStatusDraft(p()?.custom_status ?? '');
      const el = areaEl;
      if (el) {
        const rect = el.getBoundingClientRect();
        const center = rect.left + rect.width / 2;
        const left = Math.max(12, Math.min(center - popoverWidth / 2, window.innerWidth - popoverWidth - 12));
        const bottom = window.innerHeight - rect.top + 8;
        setPopoverPos({ left, bottom });
      } else {
        setPopoverPos({ left: 12, bottom: 80 });
      }
    } else {
      setPopoverPos(null);
    }
  });

  // A failed save's message belongs to that visit to the popover.
  createEffect(() => {
    if (!popoverOpen()) setStatusError('');
  });

  createEffect(() => {
    if (!popoverOpen()) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPopoverOpen(false);
        setStatusMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  onMount(() => {
    document.addEventListener('click', handleDocumentClick);
    onCleanup(() => {
      document.removeEventListener('click', handleDocumentClick);
      if (copyTimer !== undefined) window.clearTimeout(copyTimer);
    });
  });

  return (
    <>
      <Show when={playing()}>
        {(a) => <OwnNowPlaying activity={a()} action={<StreamGameButton activity={a()} />} class={`ps-3 pe-2 py-2 ${appUserDock}`} />}
      </Show>
      <div
        ref={(el) => {
          areaEl = el;
        }}
        class={`relative flex items-center gap-0.5 px-2 py-1.5 ${appUserDock}`}
      >
        <div
          id="user-area-trigger"
          role="button"
          tabIndex={0}
          aria-haspopup="dialog"
          aria-expanded={popoverOpen()}
          class={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg py-1 pl-1 pr-1.5 transition-colors hover:bg-accent/50 ${
            popoverOpen() ? 'bg-accent/50' : ''
          }`}
          onMouseEnter={() => setIsHovering(true)}
          onMouseLeave={() => setIsHovering(false)}
          onClick={() => setPopoverOpen((o) => !o)}
          onKeyDown={(e) => e.key === 'Enter' && setPopoverOpen((o) => !o)}
        >
          <div class="presence-host shrink-0">
            <MessageAvatar name={displayName()} avatar={auth.user?.avatar} user={auth.user?.id} class="size-8 text-[13px]" />
            <PresenceBadge userId={userId()} />
          </div>
          <div class="min-w-0 flex-1 text-left">
            <div class="truncate text-xs font-semibold text-foreground">{displayName()}</div>
            {/* Hovering shows your username; otherwise your custom status and game share the
                line (StatusLine), as in the members list, or your presence fills it. */}
            <Show
              when={!isHovering()}
              fallback={<div class="truncate text-[11px] leading-tight text-muted-foreground">{username()}</div>}
            >
              <StatusLine
                activity={playing()}
                customStatus={p()?.custom_status || undefined}
                fallback={statusLabel(p()?.status)}
                class="block truncate text-[11px] leading-tight text-muted-foreground"
              />
            </Show>
          </div>
        </div>
        {/* Mute / deafen sit here permanently, as on Discord, so they are one click away
            whether or not a call is up; they also set the state a later join starts with. */}
        <Show when={instance.voiceEnabled}>
          <IconButton
            size="sm"
            // In a stage's audience there is no microphone to show as open or to mute.
            icon={`fa-solid ${inAudience() || voice.session.selfMute || voice.session.selfDeaf ? 'fa-microphone-slash' : 'fa-microphone'}`}
            label={inAudience() ? t('voice.stage.listening') : voice.session.selfMute || voice.session.selfDeaf ? t('voice.unmute') : t('voice.mute')}
            disabled={inAudience()}
            class={!inAudience() && (voice.session.selfMute || voice.session.selfDeaf) ? 'text-destructive hover:text-destructive' : ''}
            aria-pressed={voice.session.selfMute || voice.session.selfDeaf}
            onClick={toggleMute}
          />
          <IconButton
            size="sm"
            icon={`fa-solid ${voice.session.selfDeaf ? 'fa-volume-xmark' : 'fa-headphones'}`}
            label={voice.session.selfDeaf ? t('voice.undeafen') : t('voice.deafen')}
            class={voice.session.selfDeaf ? 'text-destructive hover:text-destructive' : ''}
            aria-pressed={voice.session.selfDeaf}
            onClick={toggleDeafen}
          />
        </Show>
        <IconButton
          size="sm"
          icon="fa-solid fa-gear"
          label={t('common.settings')}
          onClick={() => {
            setPopoverOpen(false);
            openUserSettings();
          }}
        />
      </div>

      <Show when={popoverOpen() && popoverPos()}>
        {(pos) => (
          <Portal>
            <div
              id="user-popover"
              data-modal
              role="dialog"
              aria-label={t('userArea.dialogLabel')}
              class={`fixed ${zLayer.popover} max-h-[85vh] w-[300px] overflow-x-hidden overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden ${appMenuPopover}`}
              style={{
                left: `${pos().left}px`,
                bottom: `${pos().bottom}px`,
              }}
            >
              {/* Banner */}
              <div
                class="h-16 rounded-t-3xl bg-gradient-to-br from-primary/50 via-primary/25 to-primary/10 bg-cover bg-center"
                style={
                  auth.user?.banner
                    ? { 'background-image': `url(${auth.user.banner})` }
                    : {
                        'background-image': 'radial-gradient(circle, rgba(255,255,255,0.14) 1px, transparent 1px)',
                        'background-size': '14px 14px',
                      }
                }
              />

              {/* Avatar + name */}
              <div class="-mt-10 px-5 pb-3">
                <div class="presence-host inline-block">
                  <MessageAvatar
                    name={displayName()}
                    avatar={auth.user?.avatar}
                    user={auth.user?.id}
                    class="size-20 border-4 border-popover text-2xl font-semibold"
                  />
                  <PresenceBadge userId={userId()} />
                </div>
                <h3 class="mt-2.5 text-lg font-semibold leading-tight text-foreground">{displayName()}</h3>
                <button
                  type="button"
                  onClick={copyUsername}
                  class="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  title={t('userArea.copyUsername')}
                >
                  {copiedField() === 'username' ? t('common.copied') : username()}
                  <Icon
                    class={`fa-solid ${copiedField() === 'username' ? 'fa-check text-primary' : 'fa-regular fa-copy'} text-[10px]`}
                    aria-hidden="true"
                  />
                </button>
              </div>

              {/* Custom status */}
              <div class="px-5 pb-4">
                <label for="custom-status-input" class="sr-only">
                  {t('userArea.customStatus')}
                </label>
                <div class="relative">
                  <Icon
                    class="fa-regular fa-face-smile pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
                    aria-hidden="true"
                  />
                  <input
                    id="custom-status-input"
                    type="text"
                    placeholder={t('userArea.setCustomStatus')}
                    maxlength={128}
                    class={`${inputBaseClass} h-10 pl-9 pr-3`}
                    value={customStatusDraft()}
                    onInput={(e) => setCustomStatusDraft(e.currentTarget.value)}
                    onKeyDown={(e) => e.key === 'Enter' && setCustomStatus()}
                    onBlur={() => {
                      const draft = customStatusDraft().trim();
                      if (draft !== (p()?.custom_status ?? '')) setCustomStatus();
                    }}
                  />
                </div>
                <Show when={statusError()}>
                  <p class="mt-1.5 px-1 text-xs text-destructive" role="alert">
                    {statusError()}
                  </p>
                </Show>
              </div>

              {/* Menu items */}
              <div class="border-t border-border/70 px-2 py-2">
                <button
                  type="button"
                  aria-expanded={statusMenuOpen()}
                  class="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-foreground transition-colors hover:bg-accent/60"
                  onClick={() => setStatusMenuOpen((o) => !o)}
                >
                  <PresenceIcon status={p()?.status} class="size-3.5" />
                  {statusLabel(p()?.status)}
                  <Icon
                    class={`fa-solid fa-chevron-right ml-auto text-xs text-muted-foreground transition-transform ${
                      statusMenuOpen() ? 'rotate-90' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                <Show when={statusMenuOpen()}>
                  <div class="my-1 space-y-0.5 rounded-xl bg-muted/25 p-1">
                    <For each={STATUS_OPTIONS}>
                      {(opt) => (
                        <button
                          type="button"
                          class={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-foreground transition-colors hover:bg-accent/60 disabled:opacity-50 ${
                            (p()?.status ?? 'offline') === opt.id ? 'bg-accent/40' : ''
                          }`}
                          onClick={() => setStatus(opt.id)}
                          disabled={saving()}
                        >
                          <PresenceIcon status={opt.id} class="size-3.5" />
                          {t(opt.labelKey)}
                          <Show when={(p()?.status ?? 'offline') === opt.id}>
                            <Icon class="fa-solid fa-check ml-auto text-xs text-primary" aria-hidden="true" />
                          </Show>
                        </button>
                      )}
                    </For>
                  </div>
                </Show>

                <Show when={instance.instanceAdmin}>
                  <button
                    type="button"
                    class="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-foreground transition-colors hover:bg-accent/60"
                    onClick={() => {
                      setPopoverOpen(false);
                      navigate('/admin');
                    }}
                  >
                    <Icon class="fa-solid fa-shield-halved w-4 text-center text-muted-foreground" aria-hidden="true" />
                    {t('userArea.adminDashboard')}
                  </button>
                </Show>
                <button
                  type="button"
                  class="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-foreground transition-colors hover:bg-accent/60"
                  onClick={copyUserId}
                >
                  <Icon
                    class={`${copiedField() === 'id' ? 'fa-solid fa-check text-primary' : 'fa-regular fa-id-card text-muted-foreground'} w-4 text-center`}
                    aria-hidden="true"
                  />
                  {copiedField() === 'id' ? t('common.copied') : t('userArea.copyUserId')}
                </button>
              </div>

              {/* Desktop app: every account on this device, and sign out */}
              <Show when={isDesktop()}>
                <DesktopAccountSection
                  onClose={() => {
                    setPopoverOpen(false);
                    setStatusMenuOpen(false);
                  }}
                />
              </Show>

              {/* Edit Profile */}
              <div class="border-t border-border/70 p-3">
                <Button
                  class="w-full"
                  onClick={() => {
                    setPopoverOpen(false);
                    openUserSettings('account');
                  }}
                >
                  <Icon class="fa-solid fa-pen text-xs" aria-hidden="true" />
                  {t('userArea.editProfile')}
                </Button>
              </div>
            </div>
          </Portal>
        )}
      </Show>
    </>
  );
};
