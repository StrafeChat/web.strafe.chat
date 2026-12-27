/**
 * Stage rooms: a voice room where everyone arrives in the audience and a moderator (Mute
 * Members there) brings people up to speak. The server decides who is where; this is only
 * how the client orders and words it.
 */

import type { VoiceState } from '../../api/voice';
import { isApiError } from '../../api/ApiError';
import { setVoice } from '../../stores/voice';

/** The stage, in the order people went into the room. */
export function stageSpeakers(states: VoiceState[]): VoiceState[] {
  return states.filter((st) => st.speaker);
}

/** Who asked to speak, first come first. */
export function raisedHands(states: VoiceState[]): VoiceState[] {
  return states
    .filter((st) => !st.speaker && st.hand_raised_at)
    .sort((a, b) => Date.parse(a.hand_raised_at!) - Date.parse(b.hand_raised_at!));
}

/** The audience: raised hands first, in the order they went up, then everyone by arrival. */
export function stageAudience(states: VoiceState[]): VoiceState[] {
  const hands = raisedHands(states);
  return [...hands, ...states.filter((st) => !st.speaker && !st.hand_raised_at)];
}

/** Run a stage action, putting what went wrong where the call shows its errors. */
export async function stageAct(action: () => Promise<unknown>): Promise<boolean> {
  try {
    await action();
    return true;
  } catch (err) {
    console.warn('[voice] stage', err);
    setVoice('session', 'error', isApiError(err) && err.code === 'cannot_speak' ? 'voice.errors.stageCannotSpeak' : 'voice.errors.stageFailed');
    return false;
  }
}
