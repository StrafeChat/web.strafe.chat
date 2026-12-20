/**
 * Speaking indicators worked out on this device instead of waiting for the SFU.
 *
 * LiveKit decides who is speaking on the server and sends the list every `update_interval`
 * (400 ms by default) after smoothing it over `smooth_intervals` samples, so a ring lit up
 * half a second or more after someone started talking. Measuring the audio this device is
 * already playing lights it within one poll instead: in a browser an analyser in each
 * remote microphone's playback chain (stores/voice), on react-native-webrtc the receiver's
 * statistics (receiverLevel), and for ourselves the microphone's level while the gate is open.
 *
 * Nothing new is learned or sent: these are levels of audio this device already has.
 */

/** Level a voice counts as speaking at: -35 dBov, LiveKit's own `active_level`. */
export const SPEAKING_LEVEL = 10 ** (-35 / 20);
/** How long a voice stays "speaking" after it falls below the level: pauses between
 * words would otherwise flicker the ring. Attack is immediate. */
export const SPEAKING_HOLD_MS = 350;
/** Poll interval for the levels. A browser reads its analysers (cheap); react-native-webrtc
 * asks each receiver for statistics, a trip to native code, so less often there. */
export const SPEAKING_POLL_MS = 100;
export const SPEAKING_NATIVE_POLL_MS = 150;

/** How often to poll on this engine (react-native-webrtc has no getSynchronizationSources). */
export function speakingPollMs(): number {
  const R = (globalThis as { RTCRtpReceiver?: { prototype: LevelSource } }).RTCRtpReceiver;
  return R && typeof R.prototype.getSynchronizationSources === 'function' ? SPEAKING_POLL_MS : SPEAKING_NATIVE_POLL_MS;
}

/** Turns level samples into a set of who is speaking, with an immediate attack and a
 * short hold on release. Pure, so it can be tested without a call. */
export function createSpeakingDetector(hold = SPEAKING_HOLD_MS) {
  const lastLoud = new Map<string, number>();
  return {
    /** Feed every current speaker candidate's level (0..1, linear); returns who is speaking. */
    update(levels: ReadonlyMap<string, number>, now: number): Set<string> {
      for (const [id, level] of levels) {
        if (level >= SPEAKING_LEVEL) lastLoud.set(id, now);
      }
      const out = new Set<string>();
      for (const [id, at] of lastLoud) {
        // Someone no longer among the candidates (left, unsubscribed) drops at once.
        if (levels.has(id) && now - at <= hold) out.add(id);
        else lastLoud.delete(id);
      }
      return out;
    },
    reset() {
      lastLoud.clear();
    },
  };
}

interface LevelSource {
  getSynchronizationSources?: () => { audioLevel?: number; timestamp: number }[];
  getStats?: () => Promise<unknown>;
}

/** Whether this engine can tell us received levels at all. Browsers have
 * getSynchronizationSources; react-native-webrtc has only getStats. */
export function receiverLevelsSupported(): boolean {
  const R = (globalThis as { RTCRtpReceiver?: { prototype: LevelSource } }).RTCRtpReceiver;
  if (!R) return false;
  return typeof R.prototype.getSynchronizationSources === 'function' || typeof R.prototype.getStats === 'function';
}

/** A level older than this is from audio that has stopped arriving (muted, or silence the
 * sender no longer transmits), and counts as quiet. */
const STALE_MS = 500;

/** The level (0..1) of what a receiver last played, or 0 when it is quiet or unknown.
 *
 * Browsers' getSynchronizationSources() is the cheap read, but it carries a level only when
 * the packets do (the RTP audio-level extension), and LiveKit does not forward that to
 * subscribers - so the usual source is getStats(): the inbound stream's `audioLevel`,
 * measured on the decoded audio (after decryption). */
export async function receiverLevel(receiver: LevelSource | undefined, now = Date.now()): Promise<number> {
  if (!receiver) return 0;
  if (typeof receiver.getSynchronizationSources === 'function') {
    let best: number | undefined;
    for (const src of receiver.getSynchronizationSources()) {
      if (typeof src.audioLevel !== 'number') continue;
      // `timestamp` is on the performance clock per the spec; Chromium uses wall-clock
      // milliseconds, which are far larger.
      const age = src.timestamp > 1e12 ? now - src.timestamp : performance.now() - src.timestamp;
      best = Math.max(best ?? 0, age > STALE_MS ? 0 : src.audioLevel);
    }
    if (best !== undefined) return best;
  }
  if (typeof receiver.getStats === 'function') {
    try {
      const report = (await receiver.getStats()) as { forEach?: (cb: (v: Record<string, unknown>) => void) => void } | Record<string, unknown> | null;
      let level = 0;
      const visit = (v: Record<string, unknown>) => {
        if (v?.type === 'inbound-rtp' && v.kind === 'audio' && typeof v.audioLevel === 'number') level = Math.max(level, v.audioLevel);
      };
      if (report && typeof (report as { forEach?: unknown }).forEach === 'function') {
        (report as { forEach: (cb: (v: Record<string, unknown>) => void) => void }).forEach(visit);
      } else if (report) {
        for (const v of Object.values(report)) if (v && typeof v === 'object') visit(v as Record<string, unknown>);
      }
      return level;
    } catch {
      return 0;
    }
  }
  return 0;
}

/** The RMS level (0..1) of a block of samples, as an analyser hands them over. */
export function rmsLevel(buf: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i]! * buf[i]!;
  return buf.length ? Math.sqrt(sum / buf.length) : 0;
}

/** Our own level: the microphone's dBFS, converted, while the gate is actually open. */
export function ownLevel(micDb: number, transmitting: boolean): number {
  if (!transmitting) return 0;
  return 10 ** (Math.max(-100, micDb) / 20);
}
