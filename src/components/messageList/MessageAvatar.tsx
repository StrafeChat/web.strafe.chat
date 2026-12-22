import type { Component } from 'solid-js';
import { Show, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { userDefaultAvatarUrl, type AvatarUser } from '../../lib/userAvatar';
import { animationsPlay, maybeAnimatedUrl } from '../../lib/media/windowFocus';

interface MessageAvatarBase {
  name: string;
  avatar?: string | null;
  class?: string;
  /**
   * Play an animated avatar whenever the app is focused (profile cards). Everywhere else an
   * animated avatar holds its first frame and plays only while hovered - its own row when that
   * row carries `data-avatar-hover`, else the avatar itself - as Discord's lists do.
   */
  animate?: boolean;
}

/**
 * A round avatar. It pictures either a person or a thing (a space, an application), and the
 * caller has to say which:
 *
 * - `user`: a person (bots included). With no avatar, or one that fails to load, it shows
 *   their default avatar (`lib/defaultAvatar.ts`). Pass whatever identifies them - the user
 *   object, or the id - even when it may be missing (an unknown sender still gets index 0).
 * - `initial`: a space or application, which keeps the first-letter fallback.
 */
export type MessageAvatarProps = MessageAvatarBase & ({ user: AvatarUser; initial?: never } | { initial: true; user?: never });

/**
 * Still frames already drawn, by URL. A still avatar paints into a canvas only after its image
 * loads and decodes, which is never immediate, so every avatar that mounted again (a member
 * list row moving from Offline to Online, a list rebuilt) showed blank for a moment even when
 * the image was cached. Drawn from here, it paints in its first frame. Capped: 128x128 frames
 * are 64 KiB each, so this holds about 10 MiB at most; the least recently used go first.
 */
const STILL_SIZE = 128;
const STILL_CACHE_MAX = 160;
const stillCache = new Map<string, HTMLCanvasElement>();

function cachedStill(url: string): HTMLCanvasElement | undefined {
  const frame = stillCache.get(url);
  if (frame) {
    stillCache.delete(url);
    stillCache.set(url, frame);
  }
  return frame;
}

function rememberStill(url: string, source: HTMLCanvasElement): void {
  const frame = document.createElement('canvas');
  frame.width = STILL_SIZE;
  frame.height = STILL_SIZE;
  frame.getContext('2d')?.drawImage(source, 0, 0);
  stillCache.delete(url);
  stillCache.set(url, frame);
  while (stillCache.size > STILL_CACHE_MAX) {
    const oldest = stillCache.keys().next().value;
    if (oldest === undefined) break;
    stillCache.delete(oldest);
  }
}

export const MessageAvatar: Component<MessageAvatarProps> = (props) => {
  // URLs that failed to load in this avatar. A broken custom avatar falls back to the default,
  // and a broken default (an instance whose web root does not serve it) to the letter.
  const [failed, setFailed] = createSignal<ReadonlySet<string>>(new Set());
  const [hovered, setHovered] = createSignal(false);
  const [frameReady, setFrameReady] = createSignal(false);
  let root: HTMLDivElement | undefined;
  let still: HTMLCanvasElement | undefined;

  const src = createMemo(() => {
    const bad = failed();
    const own = props.avatar;
    if (own && !bad.has(own)) return own;
    if (props.initial) return undefined;
    const fallback = userDefaultAvatarUrl(props.user);
    return bad.has(fallback) ? undefined : fallback;
  });

  const markFailed = (url: string) => {
    setFailed((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const onError = (e: Event & { currentTarget: HTMLImageElement }) => {
    const url = e.currentTarget.getAttribute('src');
    if (url) markFailed(url);
  };

  // Only a picture that can animate needs holding: a still one is drawn as it is.
  const holds = () => maybeAnimatedUrl(src()) && !(props.animate && animationsPlay());

  createEffect(() => {
    if (!holds()) {
      setHovered(false);
      setFrameReady(false);
      return;
    }
    if (!root) return;
    const target = root.closest('[data-avatar-hover]') ?? root;
    const enter = () => setHovered(true);
    const leave = () => {
      setHovered(false);
      setFrameReady(false);
    };
    target.addEventListener('pointerenter', enter);
    target.addEventListener('pointerleave', leave);
    onCleanup(() => {
      target.removeEventListener('pointerenter', enter);
      target.removeEventListener('pointerleave', leave);
    });
  });

  createEffect(() => {
    const url = src();
    const canvas = still;
    if (!holds() || !url || !canvas) return;
    setFrameReady(false);
    const known = cachedStill(url);
    if (known) {
      canvas.width = STILL_SIZE;
      canvas.height = STILL_SIZE;
      canvas.getContext('2d')?.drawImage(known, 0, 0);
      return;
    }
    let cancelled = false;
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      void image
        .decode()
        .catch(() => undefined)
        .then(() => {
          if (cancelled || canvas !== still) return;
          const width = image.naturalWidth;
          const height = image.naturalHeight;
          if (!width || !height) return;
          const edge = Math.min(width, height);
          const context = canvas.getContext('2d');
          if (!context) return;
          canvas.width = STILL_SIZE;
          canvas.height = STILL_SIZE;
          context.clearRect(0, 0, STILL_SIZE, STILL_SIZE);
          try {
            context.drawImage(image, (width - edge) / 2, (height - edge) / 2, edge, edge, 0, 0, STILL_SIZE, STILL_SIZE);
            rememberStill(url, canvas);
          } catch {
            markFailed(url);
          }
        });
    };
    image.onerror = () => {
      if (!cancelled) markFailed(url);
    };
    image.src = url;
    onCleanup(() => {
      cancelled = true;
      image.onload = null;
      image.onerror = null;
    });
  });

  return (
    <div
      ref={(el) => {
        root = el;
      }}
      class={`app-avatar shrink-0 rounded-full flex items-center justify-center text-sm font-medium bg-popover text-foreground ring-1 ring-border/50 overflow-hidden ${props.class ?? 'size-10'}`}
    >
      <Show when={src()} fallback={(props.name?.[0] ?? '?').toUpperCase()}>
        {(url) => (
          <Show
            when={holds()}
            fallback={<img loading="lazy" decoding="async" src={url()} alt="" class="size-full rounded-[inherit] object-cover" onError={onError} />}
          >
            <span class="relative block size-full rounded-[inherit]">
              <canvas
                ref={(el) => {
                  still = el;
                }}
                class="block size-full"
                classList={{ 'opacity-0': hovered() && frameReady() }}
                aria-hidden="true"
              />
              <Show when={hovered()}>
                <img loading="lazy" decoding="async"
                  src={url()}
                  alt=""
                  class="absolute inset-0 size-full rounded-[inherit] object-cover"
                  onLoad={() => {
                    if (hovered()) setFrameReady(true);
                  }}
                  onError={(e) => {
                    setFrameReady(false);
                    onError(e);
                  }}
                />
              </Show>
            </span>
          </Show>
        )}
      </Show>
    </div>
  );
};
