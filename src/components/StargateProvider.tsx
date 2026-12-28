import { createAutomaticIdle } from '../lib/automaticIdle';
import { createInactiveMove } from '../lib/voice/inactive';
import { initPinHandlers } from '../stores/pinnedMessages';
import { initSavedMessagesHandler, loadSavedMessages } from '../stores/savedMessages';
import { initScheduledMessagesHandler, loadScheduledMessages } from '../stores/scheduledMessages';
import { initBotCommandsHandler } from '../stores/botCommands';
import { eventsReconnected, initEventsHandler } from '../stores/events';
import { initTimeoutsHandler, timeoutsReconnected } from '../stores/timeouts';
import { initWebhooksHandler } from '../stores/webhooks';
import { initBridgesHandler } from '../stores/bridges';
import type { Component } from 'solid-js';
import { createEffect, onMount, onCleanup } from 'solid-js';
import { auth } from '../stores/auth';
import { stargate } from '../stores/stargate';
import { connectStargate, disconnectStargate, subscribe, unsubscribe, resubscribeAll, onStargateReady } from '../services/stargate/client';
import { hydrateFromReady, bootstrapFromRest } from '../stores/auth';
import { rooms } from '../stores/rooms';
import { initStargateMessageHandler, loadMessages, messages } from '../stores/messages';
import { initPresenceHandler } from '../stores/presence';
import { initReadStateHandler } from '../stores/readState';
import { initTypingHandler } from '../stores/typing';
import { initRelationshipHandlers } from '../stores/relationships';
import { initRoomHandlers } from '../stores/rooms';
import { spaces, initSpaceHandlers } from '../stores/spaces';
import { initSpaceMembersHandlers, markSpaceMembersStale } from '../stores/spaceMembers';
import { initUserProfileHandler } from '../stores/userProfile';
import { initConnectionsHandler } from '../stores/connections';
import { initE2EESyncHandlers } from '../stores/e2eeSync';
import { bootstrapE2EEDevice } from '../stores/e2eeBootstrap';
import { initCustomEmojiHandlers, loadCustomEmojis } from '../stores/customEmojis';
import { initRoomNotifySettingsHandler } from '../lib/roomNotify';
import { resyncDevice } from '../lib/e2ee/service';
import { applyVoiceSettingsToSession, initPushToTalk, initVoiceHandlers, voice } from '../stores/voice';
import { voiceSettings } from '../stores/voiceSettings';
import { initGlobalShortcuts } from '../stores/globalShortcuts';
import { initInstanceHandlers, instance, loadInstanceCapabilities, loadInstanceInfo } from '../stores/instance';
import { initSpaceLayoutSync, loadSpaceLayout } from '../stores/spaceLayoutSync';
import { on } from 'solid-js';

// How long to wait for the WS READY payload before falling back to REST. Only matters
// when the socket is slow/stuck (never fires on the happy path - cleared as soon as
// READY arrives), so keep it short enough that a broken connection doesn't stall the UI.
const READY_FALLBACK_MS = 5000;

/** Connects Stargate WebSocket when authenticated; bootstrap from READY (skip REST). */
export const StargateProvider: Component<{ children?: import('solid-js').JSX.Element }> = (props) => {
  onMount(() => {
    createAutomaticIdle();
    createInactiveMove();
    onCleanup(initStargateMessageHandler());
    onCleanup(initPresenceHandler());
    onCleanup(initReadStateHandler());
    onCleanup(initPinHandlers());
    onCleanup(initSavedMessagesHandler());
    onCleanup(initScheduledMessagesHandler());
    onCleanup(initEventsHandler());
    onCleanup(initTimeoutsHandler());
    onCleanup(initBotCommandsHandler());
    onCleanup(initWebhooksHandler());
    onCleanup(initBridgesHandler());
    onCleanup(initTypingHandler());
    onCleanup(initRelationshipHandlers());
    onCleanup(initRoomHandlers());
    onCleanup(initSpaceHandlers());
    onCleanup(initSpaceMembersHandlers());
    onCleanup(initUserProfileHandler());
    onCleanup(initConnectionsHandler());
    onCleanup(initE2EESyncHandlers());
    onCleanup(initCustomEmojiHandlers());
    onCleanup(initRoomNotifySettingsHandler());
    onCleanup(initVoiceHandlers());
    onCleanup(initInstanceHandlers());
    onCleanup(initPushToTalk());
    onCleanup(initGlobalShortcuts());
    onCleanup(initSpaceLayoutSync());
    // Whether this instance has voice (and a captcha, federation...) - decides which
    // call controls exist at all.
    void loadInstanceInfo();
    // That first ask can fail (the desktop app started before the network was up, the API
    // was restarting), and a failure leaves the info unloaded rather than guessed, so ask
    // again when the network comes back. A no-op once it has loaded.
    const retryInstanceInfo = () => void loadInstanceInfo();
    window.addEventListener('online', retryInstanceInfo);
    onCleanup(() => window.removeEventListener('online', retryInstanceInfo));
  });

  onMount(() => {
    const unsub = onStargateReady((payload) => {
      // A READY means the server is reachable: if the instance info could not be loaded
      // earlier, this is the moment to get it (a no-op when it already is).
      void loadInstanceInfo();
      hydrateFromReady(payload);
      // Custom emoji aren't part of READY; one REST fetch per connection keeps the picker
      // and <:name:id> rendering warm across reconnects (membership may have changed).
      void loadCustomEmojis();
      // The spaces list's arrangement is per account, shared by every client (folders, order).
      void loadSpaceLayout();
      void loadSavedMessages();
      // Also sends, from this device, what fell due in an encrypted room while none was online.
      void loadScheduledMessages();
      eventsReconnected();
      timeoutsReconnected();
      // Member lists are cached per connection: whatever changed while the socket was
      // down was never seen, so the next visit to each space re-fetches its list.
      markSpaceMembersStale();
      // Likewise for E2EE: drain any to-device messages (room keys) that were pushed
      // while this client was disconnected.
      const uid = auth.user?.id;
      if (uid) void resyncDevice(uid).catch((err) => console.warn('[e2ee] device resync after reconnect failed', err));
      // Whether this account administers the instance - decides if the dashboard exists.
      void loadInstanceCapabilities();
    });
    onCleanup(unsub);
  });

  // When the socket comes back after a drop (mobile background, network blip), pull the
  // latest messages for the currently visible room rather than blasting parallel REST fetches
  // for every room visited in the session (other rooms refresh lazily when visited).
  createEffect(
    on(
      () => stargate.ready,
      (ready, prev) => {
        if (!ready || prev !== false) return;
        const match = typeof window !== 'undefined' ? window.location.pathname.match(/\/rooms\/([^/?#]+)/) : null;
        const activeRoomId = match?.[1];
        if (activeRoomId && messages.byRoom[activeRoomId]) {
          void loadMessages(activeRoomId, undefined, undefined, { quiet: true });
        }
      },
      { defer: true }
    )
  );

  createEffect(() => {
    const token = auth.token;
    if (token) {
      connectStargate(token);
    } else {
      disconnectStargate();
    }
  });

  // Device and processing changes made in settings reach a live call at once: the
  // microphone pipeline is rebuilt for input changes, the output device switched, and
  // volume / sensitivity re-applied.
  createEffect(
    on(
      () => [voiceSettings.inputDeviceId, voiceSettings.echoCancellation, voiceSettings.noiseSuppression, voiceSettings.autoGainControl] as const,
      () => {
        if (voice.session.status !== 'idle') void applyVoiceSettingsToSession({ input: true });
      },
      { defer: true }
    )
  );
  createEffect(
    on(
      () => voiceSettings.outputDeviceId,
      () => {
        if (voice.session.status !== 'idle') void applyVoiceSettingsToSession({ output: true });
      },
      { defer: true }
    )
  );
  createEffect(
    on(
      () => voiceSettings.cameraDeviceId,
      () => {
        if (voice.session.status !== 'idle') void applyVoiceSettingsToSession({ camera: true });
      },
      { defer: true }
    )
  );
  createEffect(
    on(
      () => [voiceSettings.inputVolume, voiceSettings.outputVolume, voiceSettings.sensitivityDb, voiceSettings.autoSensitivity] as const,
      () => {
        if (voice.session.status !== 'idle') void applyVoiceSettingsToSession({});
      },
      { defer: true }
    )
  );

  createEffect(() => {
    const token = auth.token;
    const hydrated = auth.hydrated;
    if (!token || hydrated) return;
    const t = setTimeout(() => {
      if (!auth.hydrated && auth.token) bootstrapFromRest();
    }, READY_FALLBACK_MS);
    onCleanup(() => clearTimeout(t));
  });

  createEffect(() => {
    const uid = auth.user?.id;
    // Not before the instance info is in: the device identity is named after the instance's
    // federation domain, so the engine refuses to open without it, and the bootstrap runs once
    // per session - started too early it would fail and never run again. It is asked for again
    // on READY, when the network returns and by every E2EE operation, so this waits, not stalls.
    if (uid && instance.loaded) {
      bootstrapE2EEDevice(uid).catch((err) => console.error('E2EE device bootstrap failed:', err));
    }
  });

  createEffect(() => {
    if (stargate.ready && auth.user?.id) {
      subscribe(undefined, auth.user.id);
    }
  });

  /**
   * Keep the gateway subscribed to exactly the ids `wanted()` returns while the socket is up,
   * sending frames only for ids that joined or left the set. The lists behind these sets are
   * replaced on every MESSAGE_CREATE (a room's last_message_id moves), and the old "release
   * everything, then subscribe everything" effect turned each message into an Unsubscribe and
   * a fresh Subscribe for every room - the gateway dropped each one and re-authorized it, and
   * any event published to a room inside that window never reached this client. On a drop
   * everything is released: the next connection starts with no subscriptions and the client's
   * ref counts are reset with it.
   */
  function holdSubscriptions(wanted: () => Iterable<string>): void {
    let held = new Set<string>();
    const release = () => {
      for (const id of held) unsubscribe(id, undefined);
      held = new Set();
    };
    createEffect(() => {
      if (!stargate.ready) {
        release();
        return;
      }
      const next = new Set(wanted());
      for (const id of next) if (!held.has(id)) subscribe(id, undefined);
      for (const id of held) if (!next.has(id)) unsubscribe(id, undefined);
      held = next;
    });
    onCleanup(release);
  }

  holdSubscriptions(() => spaces.spaces.map((s) => s.id).filter(Boolean));

  // Subscribe to every event-bearing channel in every space the user belongs to (skip
  // sections, forums and link rooms: they never carry room-channel events, and skipping
  // them avoids burning subscribe tokens on older gateways).
  holdSubscriptions(() => {
    const roomIds = new Set<string>();
    for (const list of Object.values(spaces.spaceRoomsBySpaceId)) {
      for (const r of list) {
        if (r.id && r.type !== 5 && r.type !== 7 && r.type !== 8) roomIds.add(r.id);
      }
    }
    return roomIds;
  });

  holdSubscriptions(() => rooms.rooms.map((r) => r.id).filter(Boolean));

  // A space joined mid-session (Discover, an invite) has its channels subscribed by the effects
  // above, but an older gateway can briefly reject those subscribes right after the join - the new
  // membership isn't visible to its authorization read yet. Re-assert subscriptions a couple of
  // times without letting unrelated space updates cancel the timers.
  let knownSpaceIds = new Set<string>();
  let resubscribeTimers: ReturnType<typeof setTimeout>[] = [];
  createEffect(() => {
    if (!stargate.ready) {
      knownSpaceIds = new Set();
      return;
    }
    const current = new Set(spaces.spaces.map((s) => s.id).filter((id): id is string => !!id));
    let added = false;
    for (const sid of current) {
      if (!knownSpaceIds.has(sid)) {
        added = true;
        break;
      }
    }
    knownSpaceIds = current;
    if (!added) return;
    resubscribeTimers.forEach(clearTimeout);
    resubscribeTimers = [setTimeout(resubscribeAll, 1500), setTimeout(resubscribeAll, 4000)];
  });
  onCleanup(() => {
    resubscribeTimers.forEach(clearTimeout);
    resubscribeTimers = [];
  });

  onCleanup(() => disconnectStargate());
  return <>{props.children}</>;
};
