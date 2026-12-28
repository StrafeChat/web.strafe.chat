import { resolveProxyUrl } from '../lib/embeds/messageEmbeds';
import { api } from './client';

/** An image or video rendition with its intrinsic size when the page declared one. */
export interface UnfurlMedia {
  url: string;
  width?: number;
  height?: number;
}

/** Link-preview metadata from the server's /unfurl endpoint (Open Graph / Twitter / meta),
 * modelled on Discord's rich embed. */
export interface LinkMetadata {
  /** og:type (article, website, video.*, image.*). */
  type?: string;
  title?: string;
  description?: string;
  /** Final/canonical URL. */
  url?: string;
  /** Provider name (shown as the footer / site line). */
  site_name?: string;
  author?: string;
  author_url?: string;
  /** Accent colour (theme-color). */
  color?: string;
  /** Favicon. */
  icon?: string;
  image?: UnfurlMedia;
  /** True for a full-width image, false for a small right-hand thumbnail. */
  image_large?: boolean;
  media_proxied?: boolean;
  has_video?: boolean;
  /** Legacy responses can include an untrusted video URL. */
  video?: UnfurlMedia;
  /** "video/mp4" (directly playable) vs "text/html" (an embed page we can't inline). */
  video_type?: string;
}

/** Fetch preview metadata for a URL. Returns {} when the link has nothing to preview. */
export async function fetchUnfurl(url: string): Promise<LinkMetadata> {
  const data = await api<LinkMetadata>(`/unfurl?url=${encodeURIComponent(url)}`);
  // Older instances return third-party addresses in these same fields.
  const image = data.media_proxied ? resolveProxyUrl(data.image?.url) : undefined;
  return {
    ...data,
    icon: data.media_proxied ? resolveProxyUrl(data.icon) : undefined,
    image: image ? { ...data.image, url: image } : undefined,
    has_video: data.has_video || !!data.video,
    video: undefined,
    video_type: undefined,
  };
}
