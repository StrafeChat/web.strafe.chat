/**
 * Messages saved for later, with their reminders: private to the account, the same on every
 * client signed in to it. The server holds only which messages (api/savedMessages.ts); their
 * content is read, and decrypted, like any other message when it is shown.
 */
import { createMemo, createRoot, createSignal } from 'solid-js';
import { createStore, produce, reconcile } from 'solid-js/store';
import { getMessage } from '../api/messages';
import type { RoomParticipant } from '../api/rooms';
import { deleteSavedMessage, listSavedMessages, putSavedMessage, type SavedMessage } from '../api/savedMessages';
import { getMessagePreviewSource, getMessageSenderDisplay, messagePreviewText } from '../components/messageList/utils';
import { formatDate, t } from '../i18n';
import { translateCaughtApiError } from '../lib/formatApiError';
import { requestNavigate } from '../lib/notifications';
import { roomLinkPath, spaceIdOfRoomInStore } from '../lib/roomLinks';
import { absoluteUrl, userAvatarUrl } from '../lib/userAvatar';
import { onStargateEvent } from '../services/stargate/client';
import { auth } from './auth';
import { confirmDialog } from './confirmDialog';
import type { ContextMenuItem } from './contextMenu';
import { decryptServerMessages, type DecryptedMessage } from './messages';
import { rooms } from './rooms';
import { spaceMembers } from './spaceMembers';
import { notificationPrefs, playNotificationSound, showDesktopNotification } from './notificationPrefs';

const [saved, setSaved] = createStore<{ byId: Record<string, SavedMessage>; loaded: boolean; failed: boolean }>({
  byId: {},
  loaded: false,
  failed: false,
});

export { saved as savedMessages };

const isDue = (it: SavedMessage) => !!it.reminded_at;

/** The list as shown: reminders that went off first, then newest saved first. */
export const savedList = createRoot(() =>
  createMemo(() =>
    Object.values(saved.byId).sort(
      (a, b) => Number(isDue(b)) - Number(isDue(a)) || Date.parse(b.saved_at) - Date.parse(a.saved_at) || b.message_id.localeCompare(a.message_id)
    )
  )
);

/** Reminders that went off and have not been dealt with. */
export const dueReminderCount = createRoot(() => createMemo(() => Object.values(saved.byId).filter(isDue).length));

export const isMessageSaved = (messageId: string) => !!saved.byId[messageId];

/** Read the list from the server. Once per connection: events were missed while it was down. */
export async function loadSavedMessages(): Promise<void> {
  try {
    const items = await listSavedMessages();
    setSaved('byId', reconcile(Object.fromEntries(items.map((it) => [it.message_id, it]))));
    setSaved({ loaded: true, failed: false });
  } catch (err) {
    console.error('Loading saved messages failed:', err);
    if (!saved.loaded) setSaved('failed', true);
  }
}

const put = (it: SavedMessage) => setSaved('byId', it.message_id, it);
const drop = (id: string) => setSaved('byId', produce((m) => void delete m[id]));

/** Say why it did not work: these run from menus, which have closed by then. */
async function attempt(action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (err) {
    void confirmDialog({
      title: t('saved.failedTitle'),
      body: translateCaughtApiError(err, t).join(' ') || t('saved.failedBody'),
      acknowledgeOnly: true,
      confirmLabel: t('common.close'),
      icon: 'fa-solid fa-bookmark',
    });
  }
}

export function saveMessage(roomId: string, messageId: string, remindAt?: Date | null): Promise<void> {
  return attempt(async () => put(await putSavedMessage(roomId, messageId, remindAt)));
}

export function unsaveMessage(messageId: string): Promise<void> {
  return attempt(async () => {
    await deleteSavedMessage(messageId);
    drop(messageId);
  });
}

/** Fetch a saved message for display. Null when it is gone or out of reach. */
export async function fetchSavedMessage(it: SavedMessage): Promise<DecryptedMessage | null> {
  try {
    const [msg] = await decryptServerMessages([await getMessage(it.room_id, it.message_id)]);
    return msg ?? null;
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 403 || status === 404) return null;
    throw err;
  }
}

/** The people a saved message names: the room's space, if its members are loaded (nicknames),
 * then those the server embeds in the message, as its room may never have been opened. */
export function peopleOf(msg: DecryptedMessage): RoomParticipant[] {
  const spaceId = spaceIdOfRoomInStore(msg.room_id);
  return [
    ...((spaceId && spaceMembers.bySpaceId[spaceId]) || []),
    ...(rooms.rooms.find((r) => r.id === msg.room_id)?.participants ?? []),
    ...(msg.author ? [msg.author] : []),
    ...(msg.mention_users ?? []),
  ];
}

/** The message the "pick a time" dialog (mounted in AppShell) is for. */
export const [reminderRequest, setReminderRequest] = createSignal<{ roomId: string; messageId: string } | null>(null);

/** Nine in the morning, `days` from today. */
function morning(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(9, 0, 0, 0);
  return d;
}

/** The times offered for a reminder, as menu items. */
export function reminderMenuItems(roomId: string, messageId: string): ContextMenuItem[] {
  const minutes = (n: number) => new Date(Date.now() + n * 60_000);
  const at = (d: Date) => formatDate(d, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const pick = (label: string, when: () => Date): ContextMenuItem => ({
    label,
    icon: 'fa-clock',
    onClick: () => void saveMessage(roomId, messageId, when()),
  });
  // Days until next Monday, never today.
  const monday = (8 - new Date().getDay()) % 7 || 7;
  const current = saved.byId[messageId];
  return [
    pick(t('saved.in20Minutes'), () => minutes(20)),
    pick(t('saved.in1Hour'), () => minutes(60)),
    pick(t('saved.in3Hours'), () => minutes(180)),
    pick(t('saved.tomorrow', { time: at(morning(1)) }), () => morning(1)),
    // On a Sunday that is tomorrow, already offered.
    ...(monday > 1 ? [pick(t('saved.nextWeek', { time: at(morning(monday)) }), () => morning(monday))] : []),
    { label: t('saved.pickTime'), icon: 'fa-calendar', onClick: () => setReminderRequest({ roomId, messageId }) },
    ...(current?.remind_at
      ? [{ label: t('saved.clearReminder'), icon: 'fa-bell-slash', onClick: () => void saveMessage(roomId, messageId, null) }]
      : []),
  ];
}

/** Save and Remind me, for a message's menu. */
export function savedMenuItems(roomId: string, messageId: string): ContextMenuItem[] {
  const on = isMessageSaved(messageId);
  return [
    {
      label: on ? t('saved.unsave') : t('saved.save'),
      icon: 'fa-bookmark',
      onClick: () => void (on ? unsaveMessage(messageId) : saveMessage(roomId, messageId)),
    },
    { label: t('saved.remindMe'), icon: 'fa-bell', onClick: () => undefined, submenu: reminderMenuItems(roomId, messageId) },
  ];
}

/** The person asked for this one, so neither Do Not Disturb nor a muted room holds it back. */
async function notifyReminder(it: SavedMessage): Promise<void> {
  if (notificationPrefs.sounds) playNotificationSound(notificationPrefs.volume);
  if (!notificationPrefs.desktop) return;
  const msg = await fetchSavedMessage(it).catch(() => null);
  const sender = msg ? getMessageSenderDisplay(msg, peopleOf(msg), auth.user?.id) : null;
  showDesktopNotification({
    title: sender ? t('saved.reminderFrom', { name: sender.name }) : t('saved.reminder'),
    body:
      (msg && notificationPrefs.preview && messagePreviewText(getMessagePreviewSource(msg), peopleOf(msg), auth.user?.id, 140)) ||
      t('saved.reminderBody'),
    icon: sender ? absoluteUrl(userAvatarUrl(sender.avatar, msg!.sender_id)) : undefined,
    tag: `reminder:${it.message_id}`,
    onClick: () => requestNavigate(msg ? roomLinkPath(it.room_id, spaceIdOfRoomInStore(it.room_id), it.message_id) : '/saved'),
  });
}

export function initSavedMessagesHandler(): () => void {
  return onStargateEvent((evt) => {
    if (evt.t !== 'SAVED_MESSAGE_UPDATE' && evt.t !== 'SAVED_MESSAGE_REMOVE' && evt.t !== 'SAVED_MESSAGE_REMINDER') return;
    const it = ((evt.d as { d?: unknown } | undefined)?.d ?? evt.d) as SavedMessage | undefined;
    if (!it?.message_id) return;
    if (evt.t === 'SAVED_MESSAGE_REMOVE') return drop(it.message_id);
    put(it);
    if (evt.t === 'SAVED_MESSAGE_REMINDER') void notifyReminder(it);
  });
}
