import { Icon } from './ui/Icon';
import { ForumSettingsEditor } from './forum/ForumSettingsEditor';
import { defaultForumSettings, isForumRoom, isLinkRoom, normalizeLinkUrl } from '../lib/forum';
import { Textarea } from './ui/Textarea';
import { MAX_FORUM_GUIDELINES, type ForumSettings } from '../api/spaces';
import type { Component } from 'solid-js';
import { instance, userOptionLabel } from '../stores/instance';
import { resolveProfile } from '../lib/spaceProfile';
import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import {
  deleteRoomPermissionOverride,
  deleteRoomUserPermissionOverride,
  patchSpaceRoom,
  putRoomPermissionOverride,
  putRoomUserPermissionOverride,
  type SpaceMember,
  type SpaceRoom,
} from '../api/spaces';
import {
  hasPerm,
  orPerms,
  parsePerm,
  PermViewChannel,
  ROOM_OVERRIDE_PERM_ROWS,
  togglePerm,
  VOICE_ROOM_OVERRIDE_PERM_ROWS,
  withoutPerms,
} from '../lib/spacePermissions';
import {
  applyRoomRoleOverride,
  applyRoomUserOverride,
  ensureSpaceRoles,
  removeRoomRoleOverride,
  removeRoomUserOverride,
  spaceRoles,
  spaces,
} from '../stores/spaces';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { RangeField } from './ui/RangeField';
import { MenuSelect } from './ui/MenuSelect';
import { Tabs } from './ui/Tabs';
import { Toggle } from './ui/Toggle';
import { TriStateToggle, type TriState } from './ui/TriStateToggle';
import { SettingsNav, SettingsPanel, SettingsShell } from './settings';
import { RoomWebhooksPage } from './settings/RoomWebhooksPage';
import { RoomBridgesPage } from './settings/RoomBridgesPage';
import { roomBridges } from '../stores/bridges';
import { refreshRoomWebhooks, webhooks } from '../stores/webhooks';
import { canBlockBridgedIn, canManageRolesIn, canManageWebhooksIn, canMentionEveryoneIn } from '../lib/roomPerms';
import { zLayer } from '../theme/appChrome';
import { auth } from '../stores/auth';
import { spaceAgeRestricted } from '../stores/ageRestricted';
import { confirmRetention, RETENTION_KEEP, retentionDays, retentionOptions, spaceRetentionDays } from '../stores/retention';
import { translateCaughtApiError } from '../lib/formatApiError';
import { t } from '../i18n';

type Page = 'general' | 'encryption' | 'voice' | 'forum' | 'overrides' | 'integrations';

const ROOM_TYPE_TEXT = 3;
const ROOM_TYPE_VOICE = 4;
const ROOM_TYPE_SECTION = 5;

/** Bitrate presets in bits per second (Discord's slider spans the same range). */
const BITRATE_OPTIONS = [8_000, 16_000, 32_000, 64_000, 96_000, 128_000, 256_000, 384_000];

interface Props {
  open: boolean;
  onClose: () => void;
  spaceId: string;
  room: SpaceRoom | null;
  members: SpaceMember[];
  canManageRooms: boolean;
  /** Discord's split: Manage Rooms edits the room itself, Manage Roles edits its permission
   * overrides (the server enforces the same on the override endpoints). */
  canManageRoles: boolean;
  onSaved: () => void;
}

export const SpaceRoomSettingsModal: Component<Props> = (props) => {
  const [page, setPage] = createSignal<Page>('general');
  const [busy, setBusy] = createSignal(false);
  const [err, setErr] = createSignal('');
  const [name, setName] = createSignal('');
  const [topic, setTopic] = createSignal('');
  const [slowmode, setSlowmode] = createSignal('0');
  const [announcement, setAnnouncement] = createSignal(false);
  const [ageRestricted, setAgeRestricted] = createSignal(false);
  const [spoiler, setSpoiler] = createSignal(false);
  const [retention, setRetention] = createSignal(0);
  const [e2ee, setE2ee] = createSignal(false);
  const [userLimit, setUserLimit] = createSignal(0);
  const [bitrate, setBitrate] = createSignal(64_000);
  const [linkUrl, setLinkUrl] = createSignal('');
  const [targetType, setTargetType] = createSignal<'role' | 'user'>('role');
  const [selectedRoleId, setSelectedRoleId] = createSignal('');
  const [selectedUserId, setSelectedUserId] = createSignal('');
  const [allowMask, setAllowMask] = createSignal(0);
  const [denyMask, setDenyMask] = createSignal(0);

  // Roles and overrides are read from the spaces store (populated by READY, patched by
  // gateway events). `props.room` is a snapshot from when the modal opened, so overrides
  // are looked up on the live store copy of the same room.
  createEffect(() => {
    if (props.open) void ensureSpaceRoles(props.spaceId);
  });
  const roles = createMemo(() => spaceRoles(props.spaceId));
  const liveRoom = createMemo(() =>
    props.room ? (spaces.spaceRoomsBySpaceId[props.spaceId]?.find((r) => r.id === props.room!.id) ?? props.room) : null
  );
  const roleOverrides = createMemo(() => liveRoom()?.permission_overrides);
  const userOverrides = createMemo(() => liveRoom()?.user_overrides);

  createEffect(() => {
    if (!props.open || !props.room) return;
    // Open on a page the viewer can use: Manage Webhooks alone (a room override can grant it
    // without Manage Rooms or Manage Roles) lands on Integrations.
    setPage(
      props.canManageRooms
        ? 'general'
        : props.canManageRoles
          ? 'overrides'
          : canIntegrations()
            ? 'integrations'
            : 'general'
    );
    setErr('');
    setName(props.room.name ?? '');
    setTopic(props.room.topic ?? '');
    setSlowmode(String(props.room.slowmode_seconds ?? 0));
    setAnnouncement(props.room.announcement === true);
    setAgeRestricted(props.room.age_restricted === true);
    setSpoiler(props.room.spoiler === true);
    setRetention(props.room.retention_days ?? 0);
    setE2ee(props.room.e2ee_enabled === true);
    setUserLimit(props.room.user_limit ?? 0);
    setBitrate(props.room.bitrate || 64_000);
    setLinkUrl(props.room.link_url ?? '');
  });

  const isTextRoom = () => props.room?.type === ROOM_TYPE_TEXT;
  const isVoiceRoom = () => props.room?.type === ROOM_TYPE_VOICE;
  /** A stage has a topic too: what is being talked about, in its header. */
  const isStage = () => props.room?.stage === true;
  const isForum = () => isForumRoom(props.room);
  const isLink = () => isLinkRoom(props.room);
  /** Webhooks live in text rooms and a voice room's text, for whoever has Manage Webhooks there. */
  const canWebhooks = () =>
    (isTextRoom() || isVoiceRoom()) && !!props.room && canManageWebhooksIn(props.spaceId, props.room.id);
  /** What the room is bridged with (public summaries, kept current by BRIDGE_* events). */
  const roomBridgeList = () => (props.room ? roomBridges(props.spaceId, props.room.id) : []);
  /** Kick Members or Manage Messages here: may lift blocks on bridged people. */
  const canModerateBridges = () => !!props.room && canBlockBridgedIn(props.spaceId, props.room.id);
  /** Bridges live in text rooms: their managers (Manage Webhooks) and, for the blocks, the
   * room's moderators once it is bridged. */
  const canBridges = () => isTextRoom() && (canWebhooks() || (canModerateBridges() && roomBridgeList().length > 0));
  const canIntegrations = () => canWebhooks() || canBridges();
  const overrideRows = () => (isVoiceRoom() ? VOICE_ROOM_OVERRIDE_PERM_ROWS : ROOM_OVERRIDE_PERM_ROWS);
  const voiceDirty = () => (props.room?.user_limit ?? 0) !== userLimit() || (props.room?.bitrate || 64_000) !== bitrate();

  const isSection = () => props.room?.type === ROOM_TYPE_SECTION;
  /** A channel that sits inside a category, so it can sync its permissions to that category. */
  const isChannelInCategory = () => !isSection() && !!liveRoom()?.parent_id;
  const synced = () => liveRoom()?.permissions_synced === true;
  /** While a channel is synced its overrides mirror the category's and are read-only here. */
  const syncLocked = () => isChannelInCategory() && synced();

  const everyoneRoleId = () =>
    spaces.spaces.find((sp) => sp.id === props.spaceId)?.everyone_role_id ??
    (roles() ?? []).find((r) => r.name === '@everyone')?.id ??
    '';

  /** A category is "private" when @everyone is denied View on it. Its synced channels inherit that. */
  const isPrivateCategory = () => {
    const eid = everyoneRoleId();
    const ov = roleOverrides()?.find((o) => o.role_id === eid);
    return !!ov && hasPerm(ov.deny, PermViewChannel);
  };

  async function togglePrivateCategory(next: boolean) {
    const room = props.room;
    const eid = everyoneRoleId();
    if (!room || !props.canManageRoles || !eid) return;
    setBusy(true);
    setErr('');
    try {
      const existing = roleOverrides()?.find((o) => o.role_id === eid);
      const now = new Date().toISOString();
      if (next) {
        const allow = withoutPerms(existing?.allow, PermViewChannel);
        const deny = orPerms(existing?.deny, PermViewChannel);
        await putRoomPermissionOverride(props.spaceId, room.id, eid, { allow, deny });
        applyRoomRoleOverride(props.spaceId, room.id, { role_id: eid, allow, deny, created_at: now, updated_at: now });
      } else {
        const allow = withoutPerms(existing?.allow, PermViewChannel);
        const deny = withoutPerms(existing?.deny, PermViewChannel);
        if (allow === 0 && deny === 0) {
          await deleteRoomPermissionOverride(props.spaceId, room.id, eid);
          removeRoomRoleOverride(props.spaceId, room.id, eid);
        } else {
          await putRoomPermissionOverride(props.spaceId, room.id, eid, { allow, deny });
          applyRoomRoleOverride(props.spaceId, room.id, { role_id: eid, allow, deny, created_at: now, updated_at: now });
        }
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('roomSettings.overrideSaveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleSync(next: boolean) {
    const room = props.room;
    if (!room || !props.canManageRooms) return;
    setBusy(true);
    setErr('');
    try {
      // The server clears or materializes the channel's overrides and emits the events that
      // update the store; the synced flag arrives on the room-update event.
      await patchSpaceRoom(props.spaceId, room.id, { permissions_synced: next });
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('roomSettings.overrideSaveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function saveVoice() {
    if (!props.room || !props.canManageRooms || !voiceDirty()) return;
    setBusy(true);
    setErr('');
    try {
      await patchSpaceRoom(props.spaceId, props.room.id, { user_limit: userLimit(), bitrate: bitrate() });
      props.onSaved();
      props.onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('roomSettings.saveFailed'));
    } finally {
      setBusy(false);
    }
  }
  const e2eeStored = () => props.room?.e2ee_enabled === true;
  const e2eeDirty = () => e2ee() !== e2eeStored();
  // Turning encryption on switches the room's webhooks off (the server disables them): say so
  // before it happens, when the viewer can see them.
  createEffect(() => {
    const room = props.room;
    if (props.open && room && page() === 'encryption' && canWebhooks() && !webhooks.byRoom[room.id]) {
      void refreshRoomWebhooks(room.id).catch(() => undefined);
    }
  });
  const activeWebhookCount = () =>
    props.room ? (webhooks.byRoom[props.room.id] ?? []).filter((w) => !w.disabled_reason).length : 0;
  /** Bridges a turn to encryption would switch off (everyone who can see the room knows them). */
  const activeBridgeCount = () => roomBridgeList().filter((b) => b.state !== 'disabled').length;

  createEffect(() => {
    const list = roles();
    if (!list?.length || selectedRoleId()) return;
    setSelectedRoleId(list[0]!.id);
  });

  createEffect(() => {
    if (selectedUserId() || props.members.length === 0) return;
    setSelectedUserId(props.members[0]!.id);
  });

  createEffect(() => {
    if (!props.room || page() !== 'overrides') return;
    if (targetType() === 'role') {
      const o = roleOverrides()?.find((x) => x.role_id === selectedRoleId());
      setAllowMask(parsePerm(o?.allow));
      setDenyMask(parsePerm(o?.deny));
      return;
    }
    const o = userOverrides()?.find((x) => x.user_id === selectedUserId());
    setAllowMask(parsePerm(o?.allow));
    setDenyMask(parsePerm(o?.deny));
  });

  function overrideState(bit: number): TriState {
    if (hasPerm(denyMask(), bit)) return 'deny';
    if (hasPerm(allowMask(), bit)) return 'allow';
    return 'neutral';
  }
  function setOverrideState(bit: number, state: TriState) {
    setAllowMask((prev) => togglePerm(prev, bit, state === 'allow'));
    setDenyMask((prev) => togglePerm(prev, bit, state === 'deny'));
  }

  async function saveGeneral() {
    if (!props.room || !props.canManageRooms) return;
    // Refused here rather than filled in: saving a placeholder renamed the room, for everyone,
    // to an English word nobody chose.
    const roomName = name().trim();
    if (!roomName) {
      setErr(t('common.nameRequired'));
      return;
    }
    const slow = Number.parseInt(slowmode(), 10);
    if (Number.isNaN(slow) || slow < 0) {
      setErr(t('roomSettings.slowmodeInvalid'));
      return;
    }
    let url: string | null = null;
    if (isLink()) {
      url = normalizeLinkUrl(linkUrl());
      if (!url) {
        setErr(t('linkRoom.invalidUrl'));
        return;
      }
    }
    const keeps = retention() !== (props.room.retention_days ?? 0);
    if (keeps && !(await confirmRetention(retentionDays(props.spaceId, props.room), retention() || spaceRetentionDays(props.spaceId)))) return;
    setBusy(true);
    setErr('');
    try {
      await patchSpaceRoom(props.spaceId, props.room.id, {
        name: roomName,
        // Voice rooms have no topic or slowmode (a stage has a topic); sending them
        // unchanged is harmless but pointless.
        ...(isStage() ? { topic: topic().trim() } : {}),
        ...(isVoiceRoom() || isLink() ? {} : { topic: topic().trim(), slowmode_seconds: slow }),
        ...(url ? { link_url: url } : {}),
        // Only sent when it changes: turning it off ends every follow of the room.
        ...(isTextRoom() && announcement() !== (props.room.announcement === true) ? { announcement: announcement() } : {}),
        ...(ageRestricted() !== (props.room.age_restricted === true) ? { age_restricted: ageRestricted() } : {}),
        ...(spoiler() !== (props.room.spoiler === true) ? { spoiler: spoiler() } : {}),
        ...(keeps ? { retention_days: retention() } : {}),
      });
      props.onSaved();
      props.onClose();
    } catch (e) {
      setErr(translateCaughtApiError(e, t).join(' ') || t('roomSettings.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function saveEncryption() {
    if (!props.room || !props.canManageRooms || !e2eeDirty()) return;
    setBusy(true);
    setErr('');
    try {
      await patchSpaceRoom(props.spaceId, props.room.id, { e2ee_enabled: e2ee() });
      props.onSaved();
      props.onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('roomSettings.encryptionFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function saveOverride() {
    if (!props.room || !props.canManageRoles) return;
    setBusy(true);
    setErr('');
    try {
      const now = new Date().toISOString();
      const allow = allowMask();
      const deny = denyMask();
      if (targetType() === 'role') {
        const roleId = selectedRoleId();
        if (!roleId) return;
        await putRoomPermissionOverride(props.spaceId, props.room.id, roleId, { allow, deny });
        applyRoomRoleOverride(props.spaceId, props.room.id, { role_id: roleId, allow, deny, created_at: now, updated_at: now });
      } else {
        const userId = selectedUserId();
        if (!userId) return;
        await putRoomUserPermissionOverride(props.spaceId, props.room.id, userId, { allow, deny });
        applyRoomUserOverride(props.spaceId, props.room.id, { user_id: userId, allow, deny, created_at: now, updated_at: now });
      }
      props.onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('roomSettings.overrideSaveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function clearOverride() {
    if (!props.room || !props.canManageRoles) return;
    setBusy(true);
    setErr('');
    try {
      if (targetType() === 'role') {
        const roleId = selectedRoleId();
        if (!roleId) return;
        await deleteRoomPermissionOverride(props.spaceId, props.room.id, roleId);
        removeRoomRoleOverride(props.spaceId, props.room.id, roleId);
      } else {
        const userId = selectedUserId();
        if (!userId) return;
        await deleteRoomUserPermissionOverride(props.spaceId, props.room.id, userId);
        removeRoomUserOverride(props.spaceId, props.room.id, userId);
      }
      setAllowMask(0);
      setDenyMask(0);
      props.onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('roomSettings.overrideClearFailed'));
    } finally {
      setBusy(false);
    }
  }

  const roomLabel = () =>
    isSection()
      ? props.room?.name || t('space.section')
      : `${isVoiceRoom() || isForum() || isLink() ? '' : '#'}${props.room?.name || t('intro.roomFallback')}`;

  async function saveForum(next: ForumSettings) {
    if (!props.room) return;
    setBusy(true);
    setErr('');
    try {
      await patchSpaceRoom(props.spaceId, props.room.id, { forum: next });
      props.onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('roomSettings.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsShell open={props.open && !!props.room} onClose={props.onClose} zClass={zLayer.modalStacked} labelledBy="room-settings-title">
      <SettingsNav<Page>
        title={isSection() ? t('space.sectionSettings') : t('space.roomSettings')}
        onClose={props.onClose}
        titleId="room-settings-title"
        groups={[
          {
            label: roomLabel(),
            items: [
              { id: 'general', label: t('roomSettings.general'), icon: 'fa-sliders' },
              ...(isTextRoom() ? [{ id: 'encryption' as const, label: t('roomSettings.encryption'), icon: 'fa-lock' }] : []),
              ...(isVoiceRoom() ? [{ id: 'voice' as const, label: t('roomSettings.voice'), icon: 'fa-volume-high' }] : []),
              ...(isForum() ? [{ id: 'forum' as const, label: t('roomSettings.forum'), icon: 'fa-comments' }] : []),
              { id: 'overrides', label: t('roomSettings.overridesShort'), icon: 'fa-shield-halved' },
              ...(canIntegrations() ? [{ id: 'integrations' as const, label: t('roomSettings.integrations'), icon: 'fa-plug' }] : []),
            ],
          },
        ]}
        active={page()}
        onSelect={(id) => setPage(id)}
      />
      <SettingsPanel
        title={t(`roomSettings.pages.${page()}.title`)}
        description={t(`roomSettings.pages.${page()}.description`, { room: roomLabel() })}
        onClose={props.onClose}
      >
        <Show when={err()}>
          <p class="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {err()}
          </p>
        </Show>

        <Show when={page() === 'general'}>
          <div class="max-w-xl space-y-4">
            <Input
              label={t('createRoom.name')}
              value={name()}
              onInput={(e) => setName(e.currentTarget.value)}
              disabled={!props.canManageRooms || busy()}
            />
            <Show when={isTextRoom() || isStage()}>
              <Input
                label={t('roomSettings.topic')}
                value={topic()}
                placeholder={t('roomSettings.topicPlaceholder')}
                onInput={(e) => setTopic(e.currentTarget.value)}
                disabled={!props.canManageRooms || busy()}
              />
            </Show>
            <Show when={isTextRoom()}>
              <Input
                label={t('roomSettings.slowmode')}
                type="number"
                min={0}
                value={slowmode()}
                onInput={(e) => setSlowmode(e.currentTarget.value)}
                disabled={!props.canManageRooms || busy()}
              />
              <div class="flex items-start gap-4 rounded-xl border border-border bg-muted/20 px-4 py-3.5" data-announcement-setting>
                <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
                  <Icon class="fa-solid fa-bullhorn text-sm" aria-hidden="true" />
                </div>
                <div class="min-w-0 flex-1">
                  <p class="text-[15px] font-semibold text-foreground">{t('announcements.setting')}</p>
                  <p class="mt-0.5 text-xs leading-snug text-muted-foreground">
                    {e2eeStored() ? t('announcements.settingEncrypted') : t('announcements.settingHint')}
                  </p>
                  <Show when={props.room?.announcement === true && !announcement()}>
                    <p class="mt-1.5 text-xs leading-snug text-warning" role="note">{t('announcements.settingOffWarning')}</p>
                  </Show>
                </div>
                <Toggle
                  checked={announcement()}
                  onChange={setAnnouncement}
                  disabled={!props.canManageRooms || busy() || (e2eeStored() && !announcement())}
                  label={t('announcements.setting')}
                />
              </div>
            </Show>
            <Show when={isForum()}>
              <Textarea
                label={t('forum.guidelines')}
                value={topic()}
                placeholder={t('forum.settings.guidelinesPlaceholder')}
                maxlength={MAX_FORUM_GUIDELINES}
                rows={5}
                onInput={(e) => setTopic(e.currentTarget.value)}
                disabled={!props.canManageRooms || busy()}
              />
              <Input
                label={t('forum.settings.postSlowmode')}
                type="number"
                min={0}
                value={slowmode()}
                onInput={(e) => setSlowmode(e.currentTarget.value)}
                disabled={!props.canManageRooms || busy()}
              />
            </Show>
            <Show when={isLink()}>
              <Input
                label={t('linkRoom.url')}
                type="url"
                inputmode="url"
                value={linkUrl()}
                placeholder="https://"
                maxLength={2048}
                onInput={(e) => setLinkUrl(e.currentTarget.value)}
                disabled={!props.canManageRooms || busy()}
              />
            </Show>
            <Show when={!isSection() && !isLink()}>
              <div class="flex items-start gap-4 rounded-xl border border-border bg-muted/20 px-4 py-3.5" data-spoiler-setting>
                <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
                  <Icon class="fa-solid fa-eye-slash text-sm" aria-hidden="true" />
                </div>
                <div class="min-w-0 flex-1">
                  <p class="text-[15px] font-semibold text-foreground">{t('spoiler.title')}</p>
                  <p class="mt-0.5 text-xs leading-snug text-muted-foreground">{t('spoiler.roomHint')}</p>
                  <Show when={spoiler() && !topic().trim()}>
                    <p class="mt-1.5 text-xs leading-snug text-warning" role="note">{t('spoiler.topicMissing')}</p>
                  </Show>
                </div>
                <Toggle checked={spoiler()} onChange={setSpoiler} disabled={!props.canManageRooms || busy()} label={t('spoiler.title')} />
              </div>
            </Show>
            <Show when={isTextRoom() || isVoiceRoom()}>
              <div class="flex items-start gap-4 rounded-xl border border-border bg-muted/20 px-4 py-3.5" data-retention-setting>
                <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
                  <Icon class="fa-solid fa-hourglass-half text-sm" aria-hidden="true" />
                </div>
                <div class="min-w-0 flex-1">
                  <p class="text-[15px] font-semibold text-foreground">{t('retention.setting')}</p>
                  <p class="mb-2.5 mt-0.5 text-xs leading-snug text-muted-foreground">{t('retention.roomHint')}</p>
                  <MenuSelect
                    ariaLabel={t('retention.setting')}
                    value={String(retention())}
                    options={[
                      {
                        value: '0',
                        label: t('retention.asSpace', {
                          value: spaceRetentionDays(props.spaceId) ? t('retention.days', { count: spaceRetentionDays(props.spaceId) }) : t('retention.never'),
                        }),
                      },
                      { value: String(RETENTION_KEEP), label: t('retention.never') },
                      ...retentionOptions(retention()),
                    ]}
                    onValueChange={(v) => setRetention(Number(v))}
                    disabled={!props.canManageRooms || busy()}
                  />
                </div>
              </div>
            </Show>
            <Show when={!isSection() && (instance.ageRestricted || props.room?.age_restricted)}>
              <div class="flex items-start gap-4 rounded-xl border border-border bg-muted/20 px-4 py-3.5" data-age-setting>
                <div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
                  <Icon class="fa-solid fa-shield-halved text-sm" aria-hidden="true" />
                </div>
                <div class="min-w-0 flex-1">
                  <p class="text-[15px] font-semibold text-foreground">{t('ageRestricted.title')}</p>
                  <p class="mt-0.5 text-xs leading-snug text-muted-foreground">
                    {spaceAgeRestricted(props.spaceId)
                      ? t('ageRestricted.roomBySpace')
                      : auth.user?.underage
                        ? t('ageRestricted.adultsOnly')
                        : t('ageRestricted.roomHint')}
                  </p>
                  <Show when={ageRestricted() && announcement()}>
                    <p class="mt-1.5 text-xs leading-snug text-warning" role="note">{t('ageRestricted.announcementNote')}</p>
                  </Show>
                </div>
                <Toggle
                  checked={ageRestricted() || spaceAgeRestricted(props.spaceId)}
                  onChange={setAgeRestricted}
                  disabled={!props.canManageRooms || busy() || spaceAgeRestricted(props.spaceId) || auth.user?.underage === true}
                  label={t('ageRestricted.title')}
                />
              </div>
            </Show>
            <div class="pt-2">
              <Button type="button" onClick={() => saveGeneral()} disabled={!props.canManageRooms || busy()} loading={busy()}>
                {t('roomSettings.save')}
              </Button>
            </div>
          </div>
        </Show>

        <Show when={page() === 'forum' && liveRoom()}>
          <ForumSettingsEditor
            value={liveRoom()!.forum ?? defaultForumSettings()}
            spaceId={props.spaceId}
            disabled={!props.canManageRooms || busy()}
            busy={busy()}
            onSave={(next) => void saveForum(next)}
          />
        </Show>

        <Show when={page() === 'encryption'}>
          <div class="max-w-xl space-y-4">
            <div class="flex items-center gap-4 rounded-xl border border-border bg-muted/20 px-4 py-3.5">
              <div
                class={`flex size-10 shrink-0 items-center justify-center rounded-lg ${
                  e2ee() ? 'bg-primary/15 text-primary' : 'bg-muted/60 text-muted-foreground'
                }`}
              >
                <Icon class={`fa-solid ${e2ee() ? 'fa-lock' : 'fa-lock-open'} text-sm`} aria-hidden="true" />
              </div>
              <div class="min-w-0 flex-1">
                <p class="text-[15px] font-semibold text-foreground">{t('room.groupSettings.e2ee')}</p>
                <p class="mt-0.5 text-xs leading-snug text-muted-foreground">
                  {props.room?.announcement === true && !e2ee()
                    ? t('announcements.encryptionBlocked')
                    : e2ee()
                      ? t('roomSettings.e2eeOnHint')
                      : t('roomSettings.e2eeOffHint')}
                </p>
              </div>
              <Toggle
                checked={e2ee()}
                onChange={setE2ee}
                disabled={!props.canManageRooms || busy() || (props.room?.announcement === true && !e2ee())}
                label={t('room.groupSettings.e2ee')}
              />
            </div>

            <Show when={e2ee() && !e2eeStored() && (activeWebhookCount() > 0 || activeBridgeCount() > 0)}>
              <p class="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground" role="note" data-e2ee-integrations-warning>
                <Icon class="fa-solid fa-plug-circle-xmark mt-0.5 text-warning" aria-hidden="true" />
                <span>
                  <Show when={activeWebhookCount() > 0}>{t('webhooks.e2eeWarning', { count: activeWebhookCount() })} </Show>
                  <Show when={activeBridgeCount() > 0}>
                    {activeWebhookCount() > 0
                      ? t('bridges.e2eeWarningAlso', { count: activeBridgeCount() })
                      : t('bridges.e2eeWarning', { count: activeBridgeCount() })}
                  </Show>
                </span>
              </p>
            </Show>

            <div class="space-y-2 rounded-xl border border-border/60 bg-card/10 p-4">
              <p class="text-sm font-medium text-foreground">{t('roomSettings.e2eeWhatChanges')}</p>
              <ul class="list-disc space-y-1.5 ps-5 text-xs leading-snug text-muted-foreground">
                <li>{t('roomSettings.e2eePoint1')}</li>
                <li>{t('roomSettings.e2eePoint2')}</li>
                <li>{t('roomSettings.e2eePoint3')}</li>
                <li>{t('roomSettings.e2eePoint4')}</li>
              </ul>
            </div>

            <div class="flex items-center gap-3 pt-2">
              <Button
                type="button"
                onClick={() => saveEncryption()}
                disabled={!props.canManageRooms || busy() || !e2eeDirty()}
                loading={busy()}
              >
                {e2ee() ? t('roomSettings.turnOnEncryption') : t('roomSettings.turnOffEncryption')}
              </Button>
              <Show when={e2eeDirty()}>
                <Button type="button" variant="outline" onClick={() => setE2ee(e2eeStored())} disabled={busy()}>
                  {t('common.revert')}
                </Button>
              </Show>
            </div>
          </div>
        </Show>

        <Show when={page() === 'voice'}>
          <div class="max-w-xl space-y-5">
            <div class="space-y-1.5">
              <RangeField
                label={t('roomSettings.userLimit')}
                min={0}
                max={99}
                value={userLimit()}
                valueLabel={userLimit() === 0 ? t('roomSettings.unlimited') : t('roomSettings.userLimitValue', { count: userLimit() })}
                disabled={!props.canManageRooms || busy()}
                onChange={(v) => setUserLimit(v)}
              />
              <p class="text-xs text-muted-foreground">{t('roomSettings.userLimitHint')}</p>
            </div>
            <div class="space-y-1.5">
              <MenuSelect
                label={t('roomSettings.bitrate')}
                value={String(bitrate())}
                options={BITRATE_OPTIONS.map((b) => ({ value: String(b), label: `${b / 1000} kbps` }))}
                disabled={!props.canManageRooms || busy()}
                onValueChange={(v) => setBitrate(Number(v))}
              />
              <p class="text-xs text-muted-foreground">{t('roomSettings.bitrateHint')}</p>
            </div>
            <div class="pt-1">
              <Button type="button" onClick={() => saveVoice()} disabled={!props.canManageRooms || busy() || !voiceDirty()} loading={busy()}>
                {t('roomSettings.save')}
              </Button>
            </div>
          </div>
        </Show>

        <Show when={page() === 'integrations' && props.room}>
          {(room) => (
            <div class="space-y-8">
              <Show when={canWebhooks()}>
                <RoomWebhooksPage
                  spaceId={props.spaceId}
                  roomId={room().id}
                  roomLabel={roomLabel()}
                  canManage={canWebhooks()}
                  canMentionEveryone={canMentionEveryoneIn(props.spaceId, room().id)}
                  encrypted={liveRoom()?.e2ee_enabled === true}
                />
              </Show>
              <Show when={canBridges()}>
                <RoomBridgesPage
                  spaceId={props.spaceId}
                  roomId={room().id}
                  canManage={canWebhooks()}
                  canManageRoles={props.canManageRoles || canManageRolesIn(props.spaceId, room().id)}
                  canModerate={canModerateBridges()}
                  encrypted={liveRoom()?.e2ee_enabled === true}
                />
              </Show>
            </div>
          )}
        </Show>

        <Show when={page() === 'overrides'}>
          <div class="max-w-2xl space-y-4">
            <Show when={isSection()}>
              <div class="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-card/10 px-4 py-3">
                <div class="min-w-0">
                  <p class="text-sm font-medium text-foreground">{t('roomSettings.privateSection')}</p>
                  <p class="text-xs text-muted-foreground">{t('roomSettings.privateSectionHelp')}</p>
                </div>
                <Toggle
                  checked={isPrivateCategory()}
                  disabled={!props.canManageRoles || busy()}
                  label={t('roomSettings.privateSection')}
                  onChange={(v) => void togglePrivateCategory(v)}
                />
              </div>
            </Show>
            <Show when={isChannelInCategory()}>
              <div class="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-card/10 px-4 py-3">
                <div class="min-w-0">
                  <p class="text-sm font-medium text-foreground">{t('roomSettings.syncSection')}</p>
                  <p class="text-xs text-muted-foreground">{t('roomSettings.syncSectionHelp')}</p>
                </div>
                <Toggle
                  checked={synced()}
                  disabled={!props.canManageRooms || busy()}
                  label={t('roomSettings.syncSection')}
                  onChange={(v) => void toggleSync(v)}
                />
              </div>
              <Show when={syncLocked()}>
                <p class="rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-xs text-foreground/90">
                  {t('roomSettings.syncedNote')}
                </p>
              </Show>
            </Show>
            <Tabs
              size="sm"
              aria-label={t('roomSettings.overrideTarget')}
              value={targetType()}
              onChange={(v) => setTargetType(v)}
              items={[
                { id: 'role', label: t('roomSettings.roleOverride') },
                { id: 'user', label: t('roomSettings.memberOverride') },
              ]}
            />

            <div class="max-w-md">
              <Show when={targetType() === 'role'}>
                <MenuSelect
                  label={t('roomSettings.role')}
                  value={selectedRoleId()}
                  options={(roles() ?? []).map((r) => ({ value: r.id, label: r.name }))}
                  onValueChange={setSelectedRoleId}
                />
              </Show>
              <Show when={targetType() === 'user'}>
                <MenuSelect
                  label={t('roomSettings.member')}
                  value={selectedUserId()}
                  options={props.members.map((m) => ({
                    value: m.id,
                    label: userOptionLabel({ username: m.username, display_name: resolveProfile(m, m, m.username).name }),
                  }))}
                  onValueChange={setSelectedUserId}
                />
              </Show>
            </div>

            <div class="space-y-1 rounded-xl border border-border/60 bg-card/10 p-2">
              <For each={overrideRows()}>
                {(row) => (
                  <div class="flex items-center justify-between gap-4 rounded-lg px-3 py-3 hover:bg-muted/20">
                    <div class="min-w-0 flex-1">
                      <p class="text-sm font-medium text-foreground">{row.label}</p>
                      <p class="text-xs text-muted-foreground">{row.description}</p>
                    </div>
                    <TriStateToggle
                      state={overrideState(row.bit)}
                      disabled={!props.canManageRoles || busy() || syncLocked()}
                      onChange={(next) => setOverrideState(row.bit, next)}
                    />
                  </div>
                )}
              </For>
            </div>
            <div class="flex flex-wrap gap-2">
              <Button type="button" onClick={() => saveOverride()} disabled={!props.canManageRoles || busy() || syncLocked()} loading={busy()}>
                {t('roomSettings.saveOverride')}
              </Button>
              <Button type="button" variant="outline" onClick={() => clearOverride()} disabled={!props.canManageRoles || busy() || syncLocked()}>
                {t('roomSettings.clearOverride')}
              </Button>
            </div>
          </div>
        </Show>
      </SettingsPanel>
    </SettingsShell>
  );
};
