/**
 * LiveKit, loaded when a call starts rather than with the app. It is the largest library
 * the client ships (~560 KB) and most sessions never join a call, so nothing outside a call
 * may import a value from 'livekit-client' statically - types only - or Vite puts it back
 * on the startup path.
 *
 * joinVoiceRoom awaits loadLiveKit() before it creates a Room, and everything else that
 * touches LiveKit values runs on a Room, so `lk()` is always loaded by then.
 */

import type * as LiveKitModule from 'livekit-client';

export type LiveKit = typeof LiveKitModule;

let mod: LiveKit | null = null;
let loading: Promise<LiveKit> | null = null;

export function loadLiveKit(): Promise<LiveKit> {
  if (mod) return Promise.resolve(mod);
  loading ??= import('livekit-client')
    .then((m) => (mod = m))
    .catch((err) => {
      loading = null;
      throw err;
    });
  return loading;
}

/** The loaded module. Only for code running on a Room, which exists only once it is loaded. */
export function lk(): LiveKit {
  if (!mod) throw new Error('[voice] LiveKit used before it was loaded');
  return mod;
}

/**
 * Whether this browser can encrypt call media at all (insertable streams or script
 * transforms) - LiveKit's own isE2EESupported, answered without loading LiveKit, because the
 * join click must decide this synchronously.
 */
export function callEncryptionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { RTCRtpScriptTransform?: unknown; RTCRtpSender?: { prototype: { createEncodedStreams?: unknown } } };
  return typeof w.RTCRtpScriptTransform !== 'undefined' || typeof w.RTCRtpSender?.prototype.createEncodedStreams !== 'undefined';
}
