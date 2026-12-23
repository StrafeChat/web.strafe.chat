import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { readVoiceStats, voice, voiceStatesForRoom } from '../../stores/voice';
import { regionName } from '../../stores/instance';
import { voiceSettings } from '../../stores/voiceSettings';
import { voiceParticipantName } from '../../lib/voice/perms';
import { userIdOfIdentity } from '../../lib/e2ee/callKeys';
import type { AudioStreamStats, VideoStreamStats, VoiceStatsSnapshot } from '../../lib/voice/stats';
import { appMenuPanel, zLayer } from '../../theme/appChrome';
import { t } from '../../i18n';

const EDGE = 8;
const GAP = 8;
const REFRESH_MS = 1000;

const [anchor, setAnchor] = createSignal<HTMLElement | null>(null);

/** Toggle the statistics popover next to `el` (closes when opened from the same element). */
export function toggleVoiceStats(el: HTMLElement): void {
  setAnchor((cur) => (cur === el ? null : el));
}

export function closeVoiceStats(): void {
  setAnchor(null);
}

function fmtPct(v: number): string {
  return `${v < 10 ? v.toFixed(1) : Math.round(v)}%`;
}

/**
 * Discord's "voice connection info": how the media travels, round trip, what we send,
 * and per person how much of their audio and video arrived intact. Loss and concealment
 * at zero with audio that still sounds bad means the problem is acoustic, not the network.
 */
export const VoiceStatsPopover: Component = () => {
  let panel: HTMLDivElement | undefined;
  const [pos, setPos] = createSignal<{ left: number; top: number } | null>(null);
  const [snap, setSnap] = createSignal<VoiceStatsSnapshot | null>(null);

  function place() {
    const el = anchor();
    if (!el || !panel) return;
    const r = el.getBoundingClientRect();
    const w = panel.offsetWidth;
    const h = panel.offsetHeight;
    // Above the anchor when it fits (the dock sits at the bottom), else below.
    const above = r.top - h - GAP;
    const top = above >= EDGE ? above : Math.min(r.bottom + GAP, Math.max(EDGE, window.innerHeight - h - EDGE));
    const left = Math.max(EDGE, Math.min(r.left, window.innerWidth - w - EDGE));
    setPos({ left, top });
  }

  createEffect(() => {
    if (!anchor()) {
      setPos(null);
      setSnap(null);
      return;
    }
    setPos(null);
    requestAnimationFrame(place);
    const tick = () => {
      void readVoiceStats().then((s) => {
        if (!anchor()) return;
        setSnap(s);
        // The panel grows once the first reading replaces "measuring": place it again
        // or it keeps the spot measured for the short version and runs off the bottom.
        requestAnimationFrame(place);
      });
    };
    tick();
    const timer = window.setInterval(tick, REFRESH_MS);
    const onDocClick = (e: MouseEvent) => {
      if (panel?.contains(e.target as Node) || anchor()?.contains(e.target as Node)) return;
      closeVoiceStats();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeVoiceStats();
    };
    document.addEventListener('mousedown', onDocClick, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    onCleanup(() => {
      window.clearInterval(timer);
      document.removeEventListener('mousedown', onDocClick, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
    });
  });

  // Hanging up closes it.
  createEffect(() => {
    if (voice.session.status === 'idle') closeVoiceStats();
  });

  const nameOf = (identity: string) => {
    const uid = userIdOfIdentity(identity);
    const rid = voice.session.roomId ?? '';
    return voiceParticipantName(uid, voiceStatesForRoom(rid).find((s) => s.user_id === uid), voice.session.spaceId ?? undefined);
  };
  const transportText = (s: VoiceStatsSnapshot) => {
    if (!s.transport) return '…';
    const proto = s.transport.protocol ? s.transport.protocol.toUpperCase() : '…';
    return s.transport.relay ? `${proto} · ${t('voice.stats.relay')}` : proto;
  };
  const noiseText = () => {
    switch (voiceSettings.noiseSuppression) {
      case 'rnnoise':
        return t('settings.voice.noiseMode.rnnoise');
      case 'browser':
        return t('settings.voice.noiseMode.browser');
      default:
        return t('settings.voice.noiseMode.off');
    }
  };

  const qualityDot = () => {
    switch (voice.session.quality) {
      case 'excellent':
      case 'good':
        return 'bg-status-online';
      case 'poor':
        return 'bg-warning';
      case 'lost':
        return 'bg-destructive';
      default:
        return 'bg-muted-foreground';
    }
  };

  const Audio: Component<{ stats: AudioStreamStats }> = (props) => (
    <span class="flex items-center gap-1.5 tabular-nums text-muted-foreground">
      <Icon class="fa-solid fa-microphone w-3 text-center text-[10px] text-muted-foreground/70" aria-hidden="true" />
      <span>
        {t('voice.stats.loss')}{' '}
        <span class={props.stats.lossPct > 2 ? 'font-medium text-warning' : 'text-foreground/85'}>{fmtPct(props.stats.lossPct)}</span> ·{' '}
        {t('voice.stats.jitter')} {props.stats.jitterMs} ms · {t('voice.stats.concealed')} {fmtPct(props.stats.concealedPct)} ·{' '}
        {props.stats.kbps} kbps
      </span>
    </span>
  );
  const Video: Component<{ stats: VideoStreamStats; label: string }> = (props) => (
    <span class="flex items-center gap-1.5 tabular-nums text-muted-foreground">
      <Icon class="fa-solid fa-video w-3 text-center text-[10px] text-muted-foreground/70" aria-hidden="true" />
      <span>
        {props.label} {props.stats.width}×{props.stats.height} · {props.stats.fps} fps · {t('voice.stats.loss')}{' '}
        <span class={props.stats.lossPct > 2 ? 'font-medium text-warning' : 'text-foreground/85'}>{fmtPct(props.stats.lossPct)}</span> ·{' '}
        {props.stats.kbps} kbps
      </span>
    </span>
  );

  return (
    <Show when={anchor()}>
      <Portal mount={document.body}>
        <div
          ref={(el) => {
            panel = el;
          }}
          id="voice-stats-popover"
          role="dialog"
          aria-label={t('voice.stats.title')}
          class={`fixed ${zLayer.popover} w-[21rem] max-w-[calc(100vw-1rem)] ${appMenuPanel} p-3 text-xs`}
          style={{
            left: `${pos()?.left ?? -9999}px`,
            top: `${pos()?.top ?? -9999}px`,
            visibility: pos() ? 'visible' : 'hidden',
          }}
          data-voice-stats
        >
          <div class="mb-2.5 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class={`size-2 rounded-full ${qualityDot()}`} aria-hidden="true" />
              <span class="text-sm font-semibold text-foreground">{t('voice.stats.title')}</span>
            </div>
            <Show when={voice.session.encrypted}>
              <span class="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                <Icon class="fa-solid fa-lock text-[8px]" aria-hidden="true" />
                E2EE
              </span>
            </Show>
          </div>
          <Show when={snap()} fallback={<p class="py-2 text-muted-foreground">{t('voice.stats.measuring')}</p>}>
            {(s) => (
              <div class="space-y-2.5">
                <div class="grid grid-cols-2 gap-1.5 tabular-nums">
                  <div class="rounded-xl border border-white/[0.06] bg-muted/35 px-2.5 py-1.5">
                    <div class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{t('voice.stats.rtt')}</div>
                    <div class="mt-0.5 text-sm font-semibold text-foreground">
                      {s().rttMs !== undefined ? `${s().rttMs} ms` : '…'}
                    </div>
                  </div>
                  <div class="rounded-xl border border-white/[0.06] bg-muted/35 px-2.5 py-1.5">
                    <div class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{t('voice.stats.transport')}</div>
                    <div class="mt-0.5 truncate text-sm font-semibold text-foreground">{transportText(s())}</div>
                  </div>
                  <div class="rounded-xl border border-white/[0.06] bg-muted/35 px-2.5 py-1.5">
                    <div class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{t('voice.stats.sending')}</div>
                    <div class="mt-0.5 truncate text-xs font-medium text-foreground">
                      {s().outbound ? `${s().outbound!.kbps} kbps · ${fmtPct(s().outbound!.lossPct)}` : t('voice.stats.nothing')}
                    </div>
                  </div>
                  <div class="rounded-xl border border-white/[0.06] bg-muted/35 px-2.5 py-1.5">
                    <div class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{t('voice.stats.noise')}</div>
                    <div class="mt-0.5 truncate text-xs font-medium text-foreground">{noiseText()}</div>
                  </div>
                </div>
                <div class="flex items-center justify-between rounded-lg bg-muted/25 px-2.5 py-1 text-[11px]">
                  <span class="text-muted-foreground">{t('voice.stats.quality')}</span>
                  <span class="font-medium text-foreground">{t(`voice.quality.${voice.session.quality}`)}</span>
                </div>
                <Show when={voice.session.region}>
                  <div class="flex items-center justify-between rounded-lg bg-muted/25 px-2.5 py-1 text-[11px]">
                    <span class="text-muted-foreground">{t('voice.stats.region')}</span>
                    <span class="font-medium text-foreground">{regionName(voice.session.region!)}</span>
                  </div>
                </Show>
                <Show when={s().participants.length > 0} fallback={<p class="text-muted-foreground">{t('voice.stats.alone')}</p>}>
                  <ul class="space-y-2 border-t border-border/60 pt-2">
                    <For each={s().participants}>
                      {(p) => (
                        <li class="flex flex-col gap-0.5">
                          <span class="truncate font-semibold text-foreground">{nameOf(p.identity)}</span>
                          <Show when={p.microphone} fallback={<span class="text-muted-foreground">{t('voice.stats.noAudio')}</span>}>
                            {(a) => <Audio stats={a()} />}
                          </Show>
                          <Show when={p.camera}>{(v) => <Video stats={v()} label={t('voice.stats.camera')} />}</Show>
                          <Show when={p.screen}>{(v) => <Video stats={v()} label={t('voice.stats.screen')} />}</Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </div>
            )}
          </Show>
        </div>
      </Portal>
    </Show>
  );
};
