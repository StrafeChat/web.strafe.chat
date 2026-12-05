/**
 * Call sound effects: someone joining or leaving the call you are in (you included), and
 * your own mute / deafen. Synthesised with Web Audio like the ringtone, so nothing is
 * downloaded, and played on the output device chosen in voice settings where the browser
 * lets an AudioContext pick one. Off and volume live in voice settings (callSounds,
 * callSoundsVolume).
 */

import { voiceSettings } from '../../stores/voiceSettings';

export type VoiceSound = 'join' | 'leave' | 'mute' | 'unmute' | 'deafen' | 'undeafen';

interface Note {
  freq: number;
  /** Seconds after the sound starts. */
  at: number;
  dur: number;
  /** Relative loudness of this note. */
  gain?: number;
}

// Joins rise and leaves fall; mute and deafen are short, lower and softer so they never
// cover anyone talking.
const SOUNDS: Record<VoiceSound, Note[]> = {
  join: [
    { freq: 659.25, at: 0, dur: 0.11 },
    { freq: 987.77, at: 0.09, dur: 0.18 },
  ],
  leave: [
    { freq: 987.77, at: 0, dur: 0.11 },
    { freq: 587.33, at: 0.09, dur: 0.2 },
  ],
  mute: [{ freq: 440, at: 0, dur: 0.09, gain: 0.7 }],
  unmute: [{ freq: 660, at: 0, dur: 0.09, gain: 0.7 }],
  deafen: [
    { freq: 523.25, at: 0, dur: 0.08, gain: 0.7 },
    { freq: 349.23, at: 0.07, dur: 0.12, gain: 0.7 },
  ],
  undeafen: [
    { freq: 349.23, at: 0, dur: 0.08, gain: 0.7 },
    { freq: 523.25, at: 0.07, dur: 0.12, gain: 0.7 },
  ],
};

let ctx: AudioContext | null = null;
let sinkId = '';
/** Not more than one of a kind this often: a burst of joins plays once, not as a buzz. */
const lastPlayed = new Map<VoiceSound, number>();
const MIN_GAP_MS = 150;

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    ctx ??= new Ctx();
  } catch {
    return null;
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  // Follow the chosen speakers / headset (Chromium; elsewhere the default output plays it).
  const wanted = voiceSettings.outputDeviceId;
  const withSink = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
  if (wanted !== sinkId && typeof withSink.setSinkId === 'function') {
    sinkId = wanted;
    void withSink.setSinkId(wanted).catch(() => undefined);
  }
  return ctx;
}

/** Play one effect now, if call sounds are on. Never throws. */
export function playVoiceSound(kind: VoiceSound): void {
  if (!voiceSettings.callSounds || voiceSettings.callSoundsVolume <= 0) return;
  const now = Date.now();
  if (now - (lastPlayed.get(kind) ?? 0) < MIN_GAP_MS) return;
  lastPlayed.set(kind, now);
  const c = context();
  if (!c) return;
  try {
    const master = c.createGain();
    master.gain.value = 0.22 * (voiceSettings.callSoundsVolume / 100);
    master.connect(c.destination);
    const start = c.currentTime + 0.02;
    let end = start;
    for (const n of SOUNDS[kind]) {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.value = n.freq;
      const t0 = start + n.at;
      const peak = n.gain ?? 1;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.dur);
      osc.connect(g);
      g.connect(master);
      osc.start(t0);
      osc.stop(t0 + n.dur + 0.02);
      end = Math.max(end, t0 + n.dur + 0.05);
    }
    window.setTimeout(() => {
      try {
        master.disconnect();
      } catch {
        /* already gone */
      }
    }, (end - c.currentTime) * 1000 + 100);
  } catch {
    /* sound is best-effort */
  }
}
