import { createSignal } from 'solid-js';
import { auth } from '../../stores/auth';
import {
  MAX_USER_VOLUME, disconnectMember, isStageRoom, lowerMemberHand, moveMember,
  serverDeafen, serverMute, setMemberOnStage, setStreamMuted, setStreamWatching,
  setStreamVolume, setUserLocalMuted, setUserVolume, voice, voiceStatesForRoom,
} from '../../stores/voice';
import { spaces } from '../../stores/spaces';
import { voicePermsFor, voiceParticipantName } from '../../lib/voice/perms';
import { stageAct } from '../../lib/voice/stage';
import { canViewSpaceRoom } from '../../lib/spaceRoomsNav';
import { closeContextMenu, showContextMenu, type ContextMenuItem } from '../../stores/contextMenu';
import { t } from '../../i18n';

interface MenuTarget {
  userId: string;
  roomId: string;
  spaceId?: string;
}

/** Voice actions use the same renderer, positioning, controls and session as every other
 * context menu. Getters keep the existing row/slider mounted as live voice state changes. */
export function openVoiceUserMenu(e: MouseEvent, target: MenuTarget): void {
  const { userId, roomId, spaceId } = target;
  const state = () => voiceStatesForRoom(roomId).find(s => s.user_id === userId);
  const me = () => auth.user?.id;
  const self = () => userId === me();
  const perms = () => voicePermsFor(me(), spaceId, roomId);
  const ownerId = () => spaces.spaces.find(s => s.id === spaceId)?.owner_id;
  // Nobody but the owner moderates the owner.
  const canModerateTarget = () => !self() && (userId !== ownerId() || me() === ownerId());
  const moderate = () => !!spaceId && canModerateTarget();
  const stage = () => isStageRoom(spaceId, roomId);
  const listener = () => stage() && !state()?.speaker;
  const showStage = () => stage() && !self() && perms().muteMembers && (listener() || canModerateTarget());
  const straightUp = () => !!state()?.hand_raised_at || !!state()?.user?.bot;
  const hasVoice = () => !self() && !listener();
  const hasStream = () => !self() && (!!voice.media[userId]?.screen || !!state()?.self_stream);
  const moveAllowed = () => moderate() && perms().moveMembers;
  const destinations = () => !spaceId ? [] : (spaces.spaceRoomsBySpaceId[spaceId] ?? [])
    .filter(r => r.type === 4 && r.id !== roomId && canViewSpaceRoom(r, spaceId))
    .sort((a, b) => a.position - b.position);

  const [busy, setBusy] = createSignal(false);
  let session = 0;
  async function run(allowed: () => boolean, fn: () => Promise<unknown>) {
    if (busy() || !state() || !allowed()) return;
    setBusy(true);
    try {
      if (await fn() !== false) closeContextMenu(session);
    } catch (err) {
      console.error('Voice moderation failed:', err);
    } finally {
      setBusy(false);
    }
  }

  const volume = () => voice.userVolumes[userId] ?? 100;
  const localMuted = () => !!voice.localMuted[userId];
  const streamVolume = () => voice.streamVolumes[userId] ?? 100;
  const streamMuted = () => !!voice.streamMuted[userId];
  const unwatched = () => !!voice.unwatched[userId];
  const items: ContextMenuItem[] = [
    {
      group: 'stage',
      get label() { return t('voice.stage.moveToAudience'); },
      icon: 'fa-arrow-down',
      get visible() { return showStage() && !listener(); },
      get disabled() { return busy(); },
      keepOpen: true,
      onClick: () => void run(() => showStage() && !listener(), () => stageAct(() => setMemberOnStage(roomId, userId, false))),
    },
    {
      group: 'stage',
      get label() { return straightUp() ? t('voice.stage.bringUp') : state()?.invited_to_speak ? t('voice.stage.cancelInvite') : t('voice.stage.invite'); },
      get icon() { return straightUp() ? 'fa-arrow-up' : state()?.invited_to_speak ? 'fa-xmark' : 'fa-envelope'; },
      get visible() { return showStage() && listener(); },
      get disabled() { return busy(); },
      keepOpen: true,
      onClick: () => void run(() => showStage() && listener(), () => stageAct(() => setMemberOnStage(roomId, userId, !state()?.invited_to_speak || straightUp()))),
    },
    {
      group: 'stage',
      get label() { return t('voice.stage.lowerHand'); },
      icon: 'fa-hand',
      get visible() { return showStage() && listener() && !!state()?.hand_raised_at && canModerateTarget(); },
      get disabled() { return busy(); },
      keepOpen: true,
      onClick: () => void run(() => showStage() && listener() && !!state()?.hand_raised_at && canModerateTarget(), () => stageAct(() => lowerMemberHand(roomId, userId))),
    },
    {
      group: 'voice',
      get label() { return t('voice.menu.volume'); },
      get visible() { return hasVoice(); },
      range: {
        min: 0, max: MAX_USER_VOLUME,
        get value() { return volume(); },
        get displayValue() { return `${volume()}%`; },
        onInput: value => setUserVolume(userId, value),
      },
      onClick: () => {},
    },
    {
      group: 'voice',
      get label() { return localMuted() ? t('voice.menu.unmuteLocal') : t('voice.menu.muteLocal'); },
      get icon() { return localMuted() ? 'fa-volume-high' : 'fa-volume-xmark'; },
      get visible() { return hasVoice(); },
      get checked() { return localMuted(); },
      checkType: 'checkbox',
      keepOpen: true,
      onClick: () => setUserLocalMuted(userId, !localMuted()),
    },
    // The screen share has independent sound; a loud game needn't silence a person's voice.
    {
      group: 'stream',
      get label() { return t('voice.menu.streamVolume'); },
      get visible() { return hasStream(); },
      get disabled() { return streamMuted(); },
      range: {
        min: 0, max: MAX_USER_VOLUME,
        get value() { return streamVolume(); },
        get displayValue() { return streamMuted() ? t('voice.menu.streamMutedShort') : `${streamVolume()}%`; },
        onInput: value => setStreamVolume(userId, value),
      },
      onClick: () => {},
    },
    {
      group: 'stream',
      get label() { return streamMuted() ? t('voice.menu.unmuteStream') : t('voice.menu.muteStream'); },
      get icon() { return streamMuted() ? 'fa-volume-high' : 'fa-volume-xmark'; },
      get visible() { return hasStream(); },
      get checked() { return streamMuted(); },
      checkType: 'checkbox', keepOpen: true,
      onClick: () => setStreamMuted(userId, !streamMuted()),
    },
    {
      group: 'stream',
      get label() { return unwatched() ? t('voice.watchStream') : t('voice.stopWatching'); },
      get icon() { return unwatched() ? 'fa-eye' : 'fa-eye-slash'; },
      get visible() { return hasStream(); },
      get checked() { return unwatched(); },
      checkType: 'checkbox', keepOpen: true,
      onClick: () => setStreamWatching(userId, unwatched()),
    },
    {
      group: 'moderation',
      get label() { return state()?.mute ? t('voice.menu.serverUnmute') : t('voice.menu.serverMute'); },
      icon: 'fa-microphone-slash',
      get visible() { return moderate() && perms().muteMembers && !listener(); },
      get disabled() { return busy(); },
      keepOpen: true,
      onClick: () => void run(() => moderate() && perms().muteMembers && !listener(), () => serverMute(spaceId!, userId, !state()?.mute)),
    },
    {
      group: 'moderation',
      get label() { return state()?.deaf ? t('voice.menu.serverUndeafen') : t('voice.menu.serverDeafen'); },
      icon: 'fa-volume-xmark',
      get visible() { return moderate() && perms().deafenMembers; },
      get disabled() { return busy(); },
      keepOpen: true,
      onClick: () => void run(() => moderate() && perms().deafenMembers, () => serverDeafen(spaceId!, userId, !state()?.deaf)),
    },
    {
      group: 'moderation',
      get label() { return t('voice.menu.move'); },
      icon: 'fa-arrow-right-arrow-left',
      get visible() { return moveAllowed() && destinations().length > 0; },
      // Keep the open submenu visible while a request is pending.
      get submenu() { return destinations().map(r => ({
        label: r.name, icon: 'fa-volume-high',
        get disabled() { return busy(); }, keepOpen: true,
        onClick: () => void run(() => moveAllowed() && destinations().some(room => room.id === r.id), () => moveMember(spaceId!, userId, r.id)),
      })); },
      onClick: () => {},
    },
    {
      group: 'moderation',
      get label() { return t('voice.menu.disconnect'); },
      icon: 'fa-phone-slash', danger: true,
      get visible() { return moveAllowed(); },
      get disabled() { return busy(); },
      keepOpen: true,
      onClick: () => void run(moveAllowed, () => disconnectMember(spaceId!, userId)),
    },
  ];
  session = showContextMenu(e, items, undefined, {
    title: voiceParticipantName(userId, state(), spaceId),
    minWidth: 256,
    valid: () => !!state(),
  });
}
