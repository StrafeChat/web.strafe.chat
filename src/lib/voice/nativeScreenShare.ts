/**
 * Strafe's own screen-share picker in the Windows app (Tauri). WebView2's getDisplayMedia
 * always shows the browser's picker, so the shell captures the chosen screen or window itself
 * (desktop/src-tauri/src/screen_capture.rs) and posts each frame into a WebView2 shared buffer;
 * here those frames become a video track the voice store publishes like any screen share -
 * end-to-end encrypted the same way, since encryption happens on the published track.
 *
 * No sound: Windows' own picker (still offered) is the way to share audio.
 */

import { desktopPlatform, desktopShell } from '../../desktop/env';
import { nativeCaptureStart, nativeCaptureStop, onNativeCaptureEnded } from '../../desktop/native';

interface SharedBufferEvent extends Event {
  getBuffer(): ArrayBuffer;
  additionalData?: { strafeScreenFrame?: number; w?: number; h?: number };
}

interface WebView2Bridge {
  addEventListener(type: 'sharedbufferreceived', listener: (e: SharedBufferEvent) => void): void;
  removeEventListener(type: 'sharedbufferreceived', listener: (e: SharedBufferEvent) => void): void;
  releaseBuffer(buffer: ArrayBuffer): void;
}

type TrackGenerator = MediaStreamTrack & { writable: WritableStream<VideoFrame> };
type TrackGeneratorCtor = new (init: { kind: 'video' }) => TrackGenerator;

function webview2(): WebView2Bridge | null {
  const chrome = (window as unknown as { chrome?: { webview?: WebView2Bridge } }).chrome;
  return chrome?.webview && typeof chrome.webview.releaseBuffer === 'function' ? chrome.webview : null;
}

function generatorCtor(): TrackGeneratorCtor | null {
  const ctor = (window as unknown as { MediaStreamTrackGenerator?: TrackGeneratorCtor }).MediaStreamTrackGenerator;
  return typeof ctor === 'function' && typeof VideoFrame === 'function' ? ctor : null;
}

/** Whether this app can share through its own picker: the Windows app with a WebView2 new
 * enough for shared buffers and a Chromium with track generators. */
export function nativeScreenShareSupported(): boolean {
  return desktopShell() === 'tauri' && desktopPlatform() === 'windows' && !!webview2() && !!generatorCtor();
}

/** Frames handed to the track but not yet taken; more than this and new ones are dropped. */
const MAX_PENDING = 2;

export interface NativeScreenShare {
  track: MediaStreamTrack;
  /** Stop capturing and end the track. Safe to call more than once. */
  stop(): void;
}

/**
 * Start capturing `sourceId` (from the shell's source list) and return the track. `onEnded`
 * runs when the shell stops on its own - the shared window closed, the screen unplugged.
 */
export async function startNativeScreenShare(
  sourceId: string,
  opts: { fps: number; maxHeight: number; contentHint: 'detail' | 'motion' },
  onEnded: () => void,
): Promise<NativeScreenShare> {
  const bridge = webview2();
  const Generator = generatorCtor();
  if (!bridge || !Generator) throw new Error('This app cannot capture the screen itself.');

  const generator = new Generator({ kind: 'video' });
  generator.contentHint = opts.contentHint;
  const writer = generator.writable.getWriter();
  let stopped = false;
  let pending = 0;

  const onFrame = (e: SharedBufferEvent) => {
    const meta = e.additionalData;
    if (!meta || meta.strafeScreenFrame !== 1) return;
    const buffer = e.getBuffer();
    try {
      if (stopped || pending >= MAX_PENDING || !meta.w || !meta.h) return;
      // The VideoFrame copies the pixels, so the shared buffer can go back at once.
      const frame = new VideoFrame(buffer, {
        format: 'BGRA',
        codedWidth: meta.w,
        codedHeight: meta.h,
        timestamp: Math.round(performance.now() * 1000),
      });
      pending += 1;
      void writer
        .write(frame)
        .catch(() => undefined)
        .finally(() => {
          pending -= 1;
          frame.close();
        });
    } catch (err) {
      console.warn('[voice] native screen frame', err);
    } finally {
      bridge.releaseBuffer(buffer);
    }
  };

  let unlisten: (() => void) | null = null;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    bridge.removeEventListener('sharedbufferreceived', onFrame);
    unlisten?.();
    void nativeCaptureStop().catch(() => undefined);
    void writer.close().catch(() => undefined);
    generator.stop();
  };

  bridge.addEventListener('sharedbufferreceived', onFrame);
  try {
    unlisten = await onNativeCaptureEnded(() => {
      if (stopped) return;
      stop();
      onEnded();
    });
    await nativeCaptureStart(sourceId, opts.fps, opts.maxHeight);
  } catch (err) {
    stop();
    throw err;
  }
  return { track: generator, stop };
}
