/**
 * Voice shortcuts that keep working while another window has focus (desktop app only): mute,
 * deafen, leave and push-to-talk. The rest act on what is on screen, which means nothing from
 * behind another window.
 *
 * The shell listens only during a call and only while the setting is on, and is told exactly
 * which combos to listen for; it knows nothing about any other key.
 */

import { createEffect, createRoot, createSignal } from 'solid-js';
import { isDesktop } from '../desktop/env';
import { globalShortcutsInfo, onShellShortcut, setShellShortcuts, type GlobalShortcut, type GlobalShortcutsInfo } from '../desktop/native';
import { t } from '../i18n';
import { comboTypesText, keybinds } from './keybinds';
import { setGlobalShortcuts, settings } from './settings';
import { effectiveInputMode, leaveVoiceRoom, setShellPtt, toggleDeafen, toggleMute, voice } from './voice';
import { voiceSettings } from './voiceSettings';

const PTT = 'pushToTalk';

const ACTIONS = {
  toggleMute,
  toggleDeafen,
  disconnectVoice: () => void leaveVoiceRoom(),
};

/** What this desktop can do; null until known, and wherever it can do nothing. */
const [info, setInfo] = createSignal<GlobalShortcutsInfo | null>(null);
/** What went wrong the last time the shortcuts were set, for the settings page. */
const [problem, setProblem] = createSignal<'denied' | 'failed' | null>(null);
export { info as globalShortcutsSupport, problem as globalShortcutsProblem };

/**
 * Whether the shell can take this combo. Unless it only watches (`passive`), the combo stops
 * reaching every other app, so a key that types something stays out of it.
 */
function takeable(combo: string, support: GlobalShortcutsInfo): boolean {
  return !!combo && (support.mode === 'passive' || !comboTypesText(combo));
}

/** Why push-to-talk stays with this window although the setting is on; null when it doesn't. */
export function globalPttLimit(): 'release' | 'key' | null {
  const support = info();
  if (!support || !voiceSettings.pttKey) return null;
  if (!support.release) return 'release';
  return takeable(voiceSettings.pttKey, support) ? null : 'key';
}

function wanted(support: GlobalShortcutsInfo): GlobalShortcut[] {
  if (!settings.globalShortcuts || voice.session.status === 'idle') return [];
  const out: GlobalShortcut[] = [];
  for (const id of Object.keys(ACTIONS) as (keyof typeof ACTIONS)[]) {
    if (takeable(keybinds[id], support)) out.push({ id, combo: keybinds[id], description: t(`settings.keybinds.actions.${id}`) });
  }
  if (effectiveInputMode() === 'ptt' && voiceSettings.pttKey && !globalPttLimit()) {
    out.push({ id: PTT, combo: voiceSettings.pttKey, description: t('settings.voice.modePtt') });
  }
  return out;
}

function onTrigger(id: string, down: boolean): void {
  // A shell that only watches the keys sees them while this window has focus as well, where
  // the page's own listeners already act on them.
  const ours = info()?.mode === 'passive' && document.hasFocus();
  if (id === PTT) {
    setShellPtt(down, ours);
    return;
  }
  if (!down || ours || !Object.hasOwn(ACTIONS, id)) return;
  ACTIONS[id as keyof typeof ACTIONS]();
}

/** Keeps the shell's shortcuts in step with the call and the settings. Returns a disposer. */
export function initGlobalShortcuts(): () => void {
  if (!isDesktop()) return () => undefined;
  let disposed = false;
  let stopListening: (() => void) | undefined;
  let stopEffect: (() => void) | undefined;

  void (async () => {
    const support = await globalShortcutsInfo();
    if (!support || disposed) return;
    const stop = await onShellShortcut(onTrigger);
    if (disposed) {
      stop();
      return;
    }
    stopListening = stop;
    setInfo(support);
    let sent = '';
    // One at a time and in order: a desktop dialog can hold one open for as long as it likes.
    let queue = Promise.resolve();
    createRoot((dispose) => {
      stopEffect = dispose;
      createEffect(() => {
        const list = wanted(support);
        const key = JSON.stringify(list);
        if (key === sent) return;
        const first = sent === '';
        sent = key;
        // Whatever was held is no longer being watched for its release.
        setShellPtt(false);
        // The first empty set clears what a page before a reload left behind.
        if (list.length > 0 || first) setProblem(null);
        queue = queue.then(async () => {
          if (key !== sent) return;
          try {
            const result = await setShellShortcuts(list);
            if (result.denied) {
              // Asking again at every call would be a nag; turning it back on asks once more.
              setGlobalShortcuts(false);
              setProblem('denied');
            } else if (result.failed.length > 0) {
              setProblem('failed');
            }
          } catch (e) {
            console.warn('global shortcuts could not be set', e);
            if (list.length > 0) setProblem('failed');
          }
        });
      });
    });
  })();

  return () => {
    disposed = true;
    stopListening?.();
    stopEffect?.();
    if (info()) void setShellShortcuts([]).catch(() => undefined);
    setInfo(null);
  };
}
