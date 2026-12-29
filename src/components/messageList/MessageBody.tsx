import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createMemo, createSignal, onCleanup, onMount, untrack } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { parseMessageContent, parseStyleOnlyContent, walkSegments, type MessageSegment } from '../../lib/utils/markdown';
import { CodeBlock } from './CodeBlock';
import { LatexDocument } from './LatexDocument';
import { LatexMath } from './LatexMath';
import { Emoji } from '../emoji/Emoji';
import { CustomEmoji } from '../emoji/CustomEmoji';
import { extractSpaceInviteCodeFromUrl } from '../../lib/utils/spaceInviteLink';
import { SpaceInviteLinkEmbed } from '../SpaceInviteLinkEmbed';
import { LinkPreview } from './LinkPreview';
import { DynamicTimestamp } from './DynamicTimestamp';
import { VideoPlayer } from '../media';
import { HeldFrame } from '../media/HeldFrame';
import { animationsPlay, maybeAnimatedUrl } from '../../lib/media/windowFocus';
import { fitWithin } from '../../lib/attachments/format';
import { getMediaDimensions, recordMediaDimensions, hasRecentMediaFailure, recordMediaFailure, wasMediaShown } from '../../lib/mediaDimensions';
import { mediaKind, type MediaKind } from '../../lib/gif/providers';
import { openMediaViewer } from '../../stores/mediaViewer';
import { previewUrlsFor } from '../../lib/linkPreviewUrls';
import { previewUrlsBesideEmbeds } from '../../lib/embeds/messageEmbeds';
import { isExternalLink, requestOpenExternalLink } from '../../stores/externalLink';
import { findRoomLinkTarget, roomLinkFromUrl, type RoomLinkTarget } from '../../lib/roomLinks';
import { spaces } from '../../stores/spaces';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole } from '../../api/spaces';
import { spaceRoleColorHex } from '../../lib/spacePermissions';
import { resolveProfile } from '../../lib/spaceProfile';
import { CoveredMedia } from '../AgeRestricted';
import { t } from '../../i18n';

export interface MessageBodyProps {
  text: string;
  class?: string;
  /** Used to resolve <@userId> mentions to display names */
  participants?: RoomParticipant[];
  /** Used to resolve <@&roleId> mentions to role names/colors. Only relevant in space text channels. */
  spaceRoles?: SpaceRole[];
  /** When provided, user mentions become clickable (opens that user's profile card). */
  onMentionClick?: (userId: string, anchor: HTMLElement) => void;
  /** Rendered inline at the very end of the content, so an "(edited)" marker sits on the last
   * line of text instead of dropping to its own line (Discord-style). */
  trailing?: import('solid-js').JSX.Element;
  /** Render link-preview cards under the text for the http(s) URLs in this message. The caller
   * decides (non-encrypted room, or the per-user opt-in for encrypted ones). */
  allowLinkPreviews?: boolean;
  /** Links not to preview: the ones a bot's embed on the same message already shows a card for
   * (compared normalized, so a link written `https://Example.com` matches the embed's
   * `https://example.com/`). */
  skipPreviewUrls?: readonly string[];
  /** Text inside a bot's embed. Links stay links - no inline media, invite card or preview
   * card, since an embed never nests another and its images come only through the instance -
   * and emoji are never jumbo. A masked link shows where it really goes on hover. */
  embedded?: boolean;
  /** Keep invite previews small in a profile’s short About Me summary. */
  compactInvites?: boolean;
  /** Styling only (an embed's title or a field's name): bold, italic, code, emoji - no blocks,
   * links or mentions. */
  styleOnly?: boolean;
}

const pillBase = 'app-mention rounded px-1 py-0.5 font-medium';
const brandPill = `${pillBase} bg-primary/20 text-primary`;
const brandPillClickable = `${brandPill} cursor-pointer transition-colors hover:bg-primary/35 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`;

/** Find a space text channel by id across every space the user is in. */
function findChannel(roomId: string): { spaceId: string; name: string } | null {
  for (const [spaceId, list] of Object.entries(spaces.spaceRoomsBySpaceId)) {
    const r = list.find((x) => x.id === roomId);
    if (r) return { spaceId, name: r.name || t('messages.preview.unnamed') };
  }
  return null;
}

/** The icon a room link's pill shows for its room. */
function roomLinkIcon(target: RoomLinkTarget): string {
  if (target.notes) return 'fa-note-sticky';
  switch (target.type) {
    case 1:
      return 'fa-user';
    case 2:
      return 'fa-user-group';
    case 4:
      return 'fa-volume-high';
    case 6:
      return 'fa-comments';
    default:
      return 'fa-hashtag';
  }
}

/**
 * A bare link to a room or message here (lib/roomLinks), drawn as Discord draws one: a pill
 * with the room's name, and a message marker when it points at a message - instead of a web
 * preview of the app's own page. Clicking it opens the room in the app (the room-link listener
 * in lib/openRoomLink); it stays a real link, so Ctrl-click and "copy link" still work. A room
 * this client does not hold, or may not see, keeps the plain link: a click explains.
 */
const RoomLinkPill: Component<{ href: string; fallback: import('solid-js').JSX.Element }> = (props) => {
  const target = createMemo(() => {
    const link = roomLinkFromUrl(props.href);
    return link ? findRoomLinkTarget(link) : null;
  });
  return (
    <Show when={target()} fallback={props.fallback}>
      {(tg) => {
        const label = () =>
          tg().messageId
            ? t('messages.roomLink.jumpToMessage', { name: tg().name })
            : t('messages.roomLink.openRoom', { name: tg().name });
        return (
          <a
            href={props.href}
            target="_blank"
            rel="noopener noreferrer"
            class={`${brandPillClickable} inline-flex max-w-full items-baseline gap-1 align-baseline`}
            title={label()}
            aria-label={label()}
            data-room-link={tg().messageId ? 'message' : 'room'}
            onClick={guardClick(props.href)}
          >
            <Icon class={`fa-solid ${roomLinkIcon(tg())} text-[0.8em]`} aria-hidden="true" />
            <span class="truncate">{tg().name}</span>
            <Show when={tg().messageId}>
              <Icon class="fa-solid fa-chevron-right text-[0.6em] opacity-70" aria-hidden="true" />
              <Icon class="fa-regular fa-message text-[0.8em]" aria-hidden="true" />
            </Show>
          </a>
        );
      }}
    </Show>
  );
};

/** Discord-style "jumbo" emoji: a message that is nothing but a few emoji renders them big. */
const JUMBO_MAX = 10;

/**
 * ||spoiler||: blacked out until clicked, and it stays open once opened.
 *
 * The content is hidden with `visibility`, not just transparent text: a link, a mention pill, a
 * timestamp or an emoji inside sets its own colour or is an image, so `text-transparent` alone
 * left all of those readable on the black bar. Hidden content also takes no clicks, so the first
 * click on a spoilered link reveals it instead of following it. Embeds of spoilered links (inline
 * media, invite cards) are rendered only once revealed, which is what `open` is passed down for.
 */
const Spoiler: Component<{ children: (open: () => boolean) => import('solid-js').JSX.Element }> = (props) => {
  const [open, setOpen] = createSignal(false);
  return (
    <span
      role="button"
      tabIndex={open() ? -1 : 0}
      aria-label={open() ? undefined : t('messages.spoilerReveal')}
      class={`rounded px-0.5 transition-colors ${
        open()
          ? 'bg-muted/60'
          : 'cursor-pointer select-none bg-foreground/85 text-transparent hover:bg-foreground/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
      }`}
      onClick={(e) => {
        if (open()) return;
        e.stopPropagation();
        setOpen(true);
      }}
      onKeyDown={(e) => {
        if (open() || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        setOpen(true);
      }}
    >
      <span class={open() ? undefined : 'invisible'}>{untrack(() => props.children(open))}</span>
    </span>
  );
};

/** A link's click handler: an external link goes through the "leaving Strafe" check (which
 * shows where a masked link really goes); Shift+click skips it. A link to a room here has
 * already been taken by the app's room-link listener (lib/openRoomLink), which prevents the
 * default. */
export const guardClick = (href: string) => (e: MouseEvent) => {
  if (e.defaultPrevented) return;
  if (!isExternalLink(href)) return;
  if (e.shiftKey) return;
  e.preventDefault();
  requestOpenExternalLink(href);
};

/**
 * Inline media for a bare image/GIF/video link: the media itself, capped and lazy-loaded. A
 * video is a real player; an image/GIF links to its source behind the usual external-link guard.
 *
 * Many hosts serve an HTML page at a media-looking URL ("…/i/x.png" is a preview page, not a
 * PNG), so the file fails to load. When it does, fall back to a link-preview card (unfurl) if the
 * room allows one, else the plain link, so the message never renders as literally nothing.
 */
/** How long to wait for media to load before deciding the URL isn't really media and unfurling
 * it instead. Some hosts serve an HTML page that neither decodes as an image nor fires `error`,
 * so the request just hangs - a timeout is the only reliable signal. */
const MEDIA_LOAD_TIMEOUT_MS = 5000;

/** Last path segment of a URL, for a video player's aria-label / download name. */
function mediaFilename(href: string): string {
  try {
    const name = new URL(href).pathname.split('/').pop();
    return name ? decodeURIComponent(name) : href;
  } catch {
    return href;
  }
}

const MediaEmbed: Component<{ href: string; kind: MediaKind; allowLinkPreviews?: boolean; showLinkOnFail?: boolean }> = (
  props
) => {
  // A link that failed to load recently skips the attempt and goes straight to the fallback,
  // so it doesn't reflow the conversation again a few seconds after the message appears.
  // eslint-disable-next-line solid/reactivity -- href is fixed for the life of this embed (keyed by it)
  const [failed, setFailed] = createSignal(hasRecentMediaFailure(props.href));
  const [shown, setShown] = createSignal(false);
  // Seen earlier this session (re-entering the room): no skeleton, no fade.
  // eslint-disable-next-line solid/reactivity -- href is fixed for the life of this embed (keyed by it)
  const seen = props.kind !== 'video' && wasMediaShown(props.href);
  const visible = () => shown() || seen;
  let imgEl: HTMLImageElement | undefined;
  let frameEl: HTMLButtonElement | undefined;
  let ready = false; // set once the media actually loads (img onload, or the player's onReady)
  let timer: number | undefined;
  // Reserve the box from a size we cached the last time we saw this link, so a re-render (scrolling
  // back, re-entering the room) holds space and the image fades in instead of shoving text down.
  const cached = getMediaDimensions(props.href);
  const box = cached ? fitWithin(cached.width, cached.height, 400, 320) : null;
  const isReady = () => ready || !!(imgEl?.complete && imgEl.naturalWidth > 0);
  onMount(() => {
    if (failed()) return;
    // A timeout is not remembered: a slow connection must not turn a working image into a
    // card for the next ten minutes. Only a real load error (onFail) is.
    const arm = () => {
      timer = window.setTimeout(() => {
        if (!isReady()) setFailed(true);
      }, MEDIA_LOAD_TIMEOUT_MS);
    };
    // The image is loading="lazy", so the browser does not even request it while it sits far
    // up the scroller. A clock started at mount ran out on media nobody had asked for yet, and
    // older GIFs and images came back as bare links or small cards when you scrolled up to
    // them. So the clock starts once the embed nears view, when its load has really begun. A
    // video player fetches its metadata straight away, so its clock starts now.
    const el = frameEl;
    if (props.kind === 'video' || !el || typeof IntersectionObserver === 'undefined') {
      arm();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        if (!isReady()) arm();
      },
      { rootMargin: '200px' }
    );
    io.observe(el);
    onCleanup(() => io.disconnect());
  });
  onCleanup(() => clearTimeout(timer));
  // An animated picture holds still while the app is in the background (or for reduced
  // motion), and plays while hovered or focused.
  const [hovering, setHovering] = createSignal(false);
  const held = () =>
    shown() && props.kind !== 'video' && (props.kind === 'gif' || maybeAnimatedUrl(props.href)) && !animationsPlay() && !hovering();
  const onLoaded = () => {
    ready = true;
    clearTimeout(timer);
    setShown(true);
    if (imgEl) recordMediaDimensions(props.href, imgEl.naturalWidth, imgEl.naturalHeight);
  };
  const onFail = () => {
    clearTimeout(timer);
    recordMediaFailure(props.href);
    setFailed(true);
  };
  return (
    <Show
      when={!failed()}
      fallback={
        <Show
          when={props.allowLinkPreviews}
          fallback={
            <Show when={props.showLinkOnFail}>
              <a
                href={props.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={guardClick(props.href)}
                class="text-primary underline underline-offset-2 break-words hover:text-primary/90"
              >
                {props.href}
              </a>
            </Show>
          }
        >
          <LinkPreview url={props.href} />
        </Show>
      }
    >
      <CoveredMedia id={props.href} class="my-1.5 w-fit [&>div>*]:my-0">
      <Show
        when={props.kind === 'video'}
        fallback={
          <button
            ref={(el) => (frameEl = el)}
            type="button"
            class="relative my-1.5 block w-fit max-w-full cursor-zoom-in overflow-hidden rounded-lg border border-border/50 bg-muted/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            style={box ? { width: `${box.width}px`, height: `${box.height}px` } : undefined}
            onMouseEnter={() => setHovering(true)}
            onMouseLeave={() => setHovering(false)}
            onFocus={() => setHovering(true)}
            onBlur={() => setHovering(false)}
            onClick={() =>
              openMediaViewer([
                {
                  url: props.href,
                  filename: mediaFilename(props.href),
                  width: imgEl?.naturalWidth || box?.width,
                  height: imgEl?.naturalHeight || box?.height,
                },
              ])
            }
          >
            <Show when={!visible()}>
              <div class={`media-skeleton ${box ? 'absolute inset-0' : 'h-44 w-64 max-w-full'} rounded-lg`} />
            </Show>
            <img loading={seen ? 'eager' : 'lazy'} decoding={seen ? 'sync' : 'async'}
              ref={(el) => (imgEl = el)}
              src={props.href}
              alt={props.kind === 'gif' ? 'GIF' : ''}
              draggable={false}
              onLoad={onLoaded}
              onError={onFail}
              class={`rounded-lg ${seen ? '' : 'transition-opacity duration-300'} ${visible() ? 'opacity-100' : 'opacity-0'} ${held() ? 'invisible' : ''} ${
                box ? 'absolute inset-0 size-full object-contain' : visible() ? 'block max-h-80 max-w-full object-contain' : 'absolute'
              }`}
            />
            <HeldFrame img={() => imgEl} hold={held()} fit="contain" class="rounded-lg" />
          </button>
        }
      >
        <VideoPlayer
          src={props.href}
          filename={mediaFilename(props.href)}
          onReady={onLoaded}
          onError={onFail}
          class="my-1.5"
        />
      </Show>
      </CoveredMedia>
    </Show>
  );
};

export const MessageBody: Component<MessageBodyProps> = (props) => {
  const navigate = useNavigate();
  const segments = createMemo(() => (props.styleOnly ? parseStyleOnlyContent(props.text) : parseMessageContent(props.text)));
  const jumbo = createMemo(() => {
    if (props.embedded) return false;
    let count = 0;
    for (const s of segments()) {
      if (s.type === 'emoji' || s.type === 'customEmoji') count++;
      else if (s.type === 'text' && s.content.trim() === '') continue;
      else return false;
    }
    return count > 0 && count <= JUMBO_MAX;
  });
  // A message whose only content is a GIF renders as just the animation, no URL text (the
  // GIF-picker / tenor-giphy behaviour). Image, video and page links keep their URL - and the
  // media or a fallback preview card is embedded below it - so the link is never swallowed.
  const loneGif = createMemo((): { href: string; kind: MediaKind } | null => {
    if (props.embedded) return null;
    let found: { href: string; kind: MediaKind } | null = null;
    for (const s of segments()) {
      if (s.type === 'link') {
        if (s.suppressed) return null; // <...>: the author asked for no embed
        if (mediaKind(s.href) !== 'gif' || found) return null; // not a lone GIF
        found = { href: s.href, kind: 'gif' };
      } else if (s.type === 'text' && s.content.trim() === '') {
        continue;
      } else {
        return null;
      }
    }
    return found;
  });

  // Distinct http(s) links worth a preview card - not inline media (GIF/image/video, rendered
  // directly) or space invites (their own embed). Capped so a link-dump doesn't fill the screen.
  const previewUrls = createMemo(() => {
    if (!props.allowLinkPreviews || props.embedded) return [];
    return previewUrlsBesideEmbeds(previewUrlsFor(props.text), props.skipPreviewUrls);
  });


    /** One node, recursively: an inline container renders its children through the same
     * function, which is what lets **bold with *italic* inside** nest at all. `revealed` is set
     * inside a spoiler and says whether every spoiler around this node has been opened. */
    const renderSegment = (seg: MessageSegment, revealed?: () => boolean): import('solid-js').JSX.Element => {
      const kids = () => (
        <For each={(seg as { children: MessageSegment[] }).children}>{(c) => renderSegment(c, revealed)}</For>
      );
      if (seg.type === 'bold') return <strong class="font-semibold">{kids()}</strong>;
      if (seg.type === 'italic') return <em class="italic">{kids()}</em>;
      if (seg.type === 'underline') return <u class="underline underline-offset-2">{kids()}</u>;
      if (seg.type === 'strike') return <s class="line-through opacity-90">{kids()}</s>;
      if (seg.type === 'spoiler') {
        return (
          <Spoiler>
            {(open) => (
              <For each={seg.children}>{(c) => renderSegment(c, () => open() && (revealed?.() ?? true))}</For>
            )}
          </Spoiler>
        );
      }
      if (seg.type === 'heading') {
        const size = seg.level === 1 ? 'text-xl' : seg.level === 2 ? 'text-lg' : 'text-base';
        return (
          <div class={`mb-1 mt-2 block font-bold leading-tight first:mt-0 ${size}`}>{kids()}</div>
        );
      }
      if (seg.type === 'subtext') {
        return <div class="mt-0.5 block text-xs text-muted-foreground">{kids()}</div>;
      }
      if (seg.type === 'quote') {
        return (
          <div class="my-0.5 flex gap-2.5">
            <span class="w-1 shrink-0 rounded-full bg-border" aria-hidden="true" />
            <div class="min-w-0 flex-1 text-muted-foreground">{kids()}</div>
          </div>
        );
      }
      if (seg.type === 'listItem') {
        return (
          <div class="flex gap-2" style={{ 'margin-inline-start': `${seg.depth * 1.25}rem` }}>
            <span class="shrink-0 select-none text-muted-foreground">{seg.marker}</span>
            <span class="min-w-0 flex-1">{kids()}</span>
          </div>
        );
      }
        if (seg.type === 'latexDocument') {
          return <LatexDocument source={seg.source} />;
        }
        if (seg.type === 'latex') {
          return <LatexMath tex={seg.tex} display={seg.display} />;
        }
        if (seg.type === 'text') {
          return <span class="whitespace-pre-wrap">{seg.content}</span>;
        }
        if (seg.type === 'emoji') {
          return <Emoji emoji={seg.emoji} jumbo={jumbo()} />;
        }
        if (seg.type === 'customEmoji') {
          return <CustomEmoji id={seg.id} name={seg.name} jumbo={jumbo()} />;
        }
        if (seg.type === 'code') {
          return (
            <code class="app-inline-code rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">
              {seg.content}
            </code>
          );
        }
        if (seg.type === 'codeBlock') {
          return <CodeBlock lang={seg.lang} content={seg.content} />;
        }
        if (seg.type === 'link') {
          const href = seg.href;
          // A styled masked label (`` [`abc123`](url) ``) renders its styling inside the link.
          const label = () => (seg.children ? <For each={seg.children}>{(c) => renderSegment(c, revealed)}</For> : seg.text);
          // Inside a spoiler that is still closed, the embed below a link would give away what
          // the spoiler hides (the image itself, the space's name), so it waits for the reveal.
          const embedShown = () => revealed?.() ?? true;
          // <https://…>: the author suppressed this link's embed, so it stays a bare link -
          // no invite card, no inline image or video, no preview below it.
          const inviteCode = seg.suppressed || props.embedded ? null : extractSpaceInviteCodeFromUrl(href);
          if (inviteCode) {
            const inviteAnchor = () => (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                class="text-primary underline underline-offset-2 break-words hover:text-primary/90 cursor-pointer"
                onClick={guardClick(href)}
              >
                {label()}
              </a>
            );
            return (
              <Show when={embedShown()} fallback={inviteAnchor()}>
                <div class="block max-w-full my-1.5 space-y-1.5">
                  {inviteAnchor()}
                  <SpaceInviteLinkEmbed code={inviteCode} compact={props.compactInvites} />
                </div>
              </Show>
            );
          }
          const linkAnchor = () => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              title={props.embedded && seg.text !== href ? href : undefined}
              class="text-primary underline underline-offset-2 break-words hover:text-primary/90 cursor-pointer"
              onClick={guardClick(href)}
            >
              {label()}
            </a>
          );
          // A media link (GIF/image/video): keep the link and add the media (or, if the URL
          // turns out to be an HTML page, a preview card) below it. A message that is only a
          // GIF is handled by loneGif above and shows just the animation.
          const kind = seg.suppressed || props.embedded ? null : mediaKind(href);
          if (kind) {
            return (
              <Show when={embedShown()} fallback={linkAnchor()}>
                <div class="block max-w-full my-1.5 space-y-1.5">
                  {linkAnchor()}
                  <MediaEmbed href={href} kind={kind} allowLinkPreviews={props.allowLinkPreviews} />
                </div>
              </Show>
            );
          }
          // A bare link to a room or message here: a pill that opens it in the app.
          if (!props.embedded && seg.text === href && roomLinkFromUrl(href)) {
            return <RoomLinkPill href={href} fallback={linkAnchor()} />;
          }
          return linkAnchor();
        }
        if (seg.type === 'mention') {
          // Accessor, not a one-shot lookup: participants often finish loading after the
          // message has rendered (a fresh MESSAGE_CREATE beats the member list), and a
          // plain const here rendered "@Unknown" permanently for that message.
          // In a space room the participants are its member rows, so the pill shows the
          // member's nickname there, as every other name in the room does.
          const display = () => {
            const p = props.participants?.find((x) => x.id === seg.userId);
            return resolveProfile(p, p).name;
          };
          return (
            <Show when={props.onMentionClick} fallback={<span class={brandPill}>@{display()}</span>}>
              <button
                type="button"
                class={brandPillClickable}
                onClick={(e) => {
                  e.stopPropagation();
                  props.onMentionClick?.(seg.userId, e.currentTarget);
                }}
              >
                @{display()}
              </button>
            </Show>
          );
        }
        if (seg.type === 'roleMention') {
          const role = () => props.spaceRoles?.find((r) => r.id === seg.roleId);
          return (
            <Show
              when={role()}
              fallback={
                // Role no longer exists (deleted) or this context has no role data (e.g.
                // a PM rendering old space-channel content) - plain text rather than a
                // mention pill pointing at nothing.
                <span class="whitespace-pre-wrap">{`<@&${seg.roleId}>`}</span>
              }
            >
              {(r) => (
                <span
                  class={`inline-flex items-center gap-1 ${pillBase}`}
                  style={{
                    'background-color': `${spaceRoleColorHex(r().color)}26`,
                    color: spaceRoleColorHex(r().color),
                  }}
                >
                  @{r().name}
                </span>
              )}
            </Show>
          );
        }
        if (seg.type === 'channelMention') {
          const channel = () => findChannel(seg.roomId);
          return (
            <Show
              when={channel()}
              fallback={
                <span class={`${pillBase} bg-muted text-muted-foreground`} title={t('messages.roomUnavailable')}>
                  #{t('messages.unknownRoom')}
                </span>
              }
            >
              {(ch) => (
                <button
                  type="button"
                  class={brandPillClickable}
                  title={t('messages.goToRoom', { name: ch().name })}
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate(`/spaces/${ch().spaceId}/rooms/${seg.roomId}`);
                  }}
                >
                  #{ch().name}
                </button>
              )}
            </Show>
          );
        }
        if (seg.type === 'timestamp') {
          return <DynamicTimestamp unix={seg.unix} style={seg.style} />;
        }
        if (seg.type === 'everyone') {
          return <span class={brandPill}>{seg.text}</span>;
        }
      return null;
    };

  return (
    <div class={props.class}>
      <Show when={loneGif()} fallback={
      <>
      <For each={segments()}>{(seg) => renderSegment(seg)}</For>
      {props.trailing}
      </>
      }>
        {(media) => (
          <>
            <MediaEmbed href={media().href} kind={media().kind} allowLinkPreviews={props.allowLinkPreviews} showLinkOnFail />
            {props.trailing}
          </>
        )}
      </Show>
      <For each={previewUrls()}>{(u) => <LinkPreview url={u} />}</For>
    </div>
  );
};
