import { createEffect, createRoot } from 'solid-js';
import { auth } from '../stores/auth';
import { readState, getUnreadCountForDisplay } from '../stores/readState';
import { rooms, isNotesRoom } from '../stores/rooms';
import { spaces } from '../stores/spaces';
import { messages } from '../stores/messages';
import { isRoomMuted } from './roomNotify';
import { notificationBadgeCount } from './mobileNotifications';

const FAVICON_SIZE = 64;
const OVERLAY_SIZE = 32;
const BASE_ICON = '/icons/icon-192.png';
const BADGE_COLOR = '#f23f43';
const ROOM_TYPE_TEXT = 3;
const ROOM_TYPE_THREAD = 6;

export interface AppBadgeState {
  mentions: number;
  hasNotifications: boolean;
}

function hasUnreadMessages(): boolean {
  const uid = auth.user?.id;
  if (!uid) return false;
  for (const room of rooms.rooms) {
    if (room.space_id || isNotesRoom(room, uid) || isRoomMuted(room)) continue;
    if (getUnreadCountForDisplay(room.id, room, messages.byRoom[room.id] ?? [], uid) > 0) return true;
  }
  for (const space of spaces.spaces) {
    for (const room of spaces.spaceRoomsBySpaceId[space.id] ?? []) {
      if (room.type !== ROOM_TYPE_TEXT && room.type !== ROOM_TYPE_THREAD) continue;
      const stored = rooms.rooms.find((r) => r.id === room.id);
      if (isRoomMuted(stored ?? room)) continue;
      const meta = { ...room, space_id: room.space_id ?? space.id };
      if (getUnreadCountForDisplay(room.id, meta, messages.byRoom[room.id] ?? [], uid) > 0) return true;
    }
  }
  return false;
}

export function appBadgeState(): AppBadgeState {
  if (!auth.user?.id) return { mentions: 0, hasNotifications: false };
  return {
    mentions: Object.values(readState.byRoom).reduce((total, room) => total + (room.mentionCount || 0), 0),
    hasNotifications: notificationBadgeCount() > 0 || hasUnreadMessages(),
  };
}

function badgeLabel(mentions: number): string {
  return mentions > 99 ? '99+' : String(mentions);
}

function paintBadge(ctx: CanvasRenderingContext2D, size: number, mentions: number, full: boolean): void {
  const radius = full ? size * 0.46 : size * 0.3;
  const margin = full ? 0 : size * 0.025;
  const cx = full ? size / 2 : size - radius - margin;
  const cy = full ? size / 2 : size - radius - margin;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = BADGE_COLOR;
  ctx.fill();
  if (mentions <= 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    return;
  }
  const label = badgeLabel(mentions);
  const scale = full
    ? label.length >= 3
      ? 0.38
      : label.length === 2
        ? 0.5
        : 0.62
    : label.length >= 3
      ? 0.25
      : label.length === 2
        ? 0.32
        : 0.4;
  ctx.fillStyle = '#fff';
  ctx.font = `800 ${Math.round(size * scale)}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, cy + size * 0.02);
}

function canvasOf(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = size;
  element.height = size;
  const context = element.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable.');
  return [element, context];
}

let baseIcon: HTMLImageElement | null = null;
let baseIconLoad: Promise<HTMLImageElement> | null = null;

function loadBaseIcon(): Promise<HTMLImageElement> {
  if (baseIcon) return Promise.resolve(baseIcon);
  if (!baseIconLoad) {
    baseIconLoad = new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        baseIcon = image;
        resolve(image);
      };
      image.onerror = () => {
        baseIconLoad = null;
        reject(new Error('Could not load the app icon.'));
      };
      image.src = BASE_ICON;
    });
  }
  return baseIconLoad;
}

async function faviconUrl(mentions: number | null): Promise<string> {
  const image = await loadBaseIcon();
  const [element, ctx] = canvasOf(FAVICON_SIZE);
  ctx.save();
  ctx.beginPath();
  ctx.arc(FAVICON_SIZE / 2, FAVICON_SIZE / 2, FAVICON_SIZE / 2, 0, Math.PI * 2);
  ctx.clip();
  const source = image.naturalWidth * 0.62;
  const offset = (image.naturalWidth - source) / 2;
  ctx.drawImage(image, offset, offset, source, source, 0, 0, FAVICON_SIZE, FAVICON_SIZE);
  ctx.restore();
  if (mentions !== null) paintBadge(ctx, FAVICON_SIZE, mentions, false);
  return element.toDataURL('image/png');
}

export async function badgeOverlayPng(mentions: number): Promise<Uint8Array> {
  const [element, ctx] = canvasOf(OVERLAY_SIZE);
  paintBadge(ctx, OVERLAY_SIZE, mentions, true);
  const blob = await new Promise<Blob | null>((resolve) => element.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not draw the app badge.');
  return new Uint8Array(await blob.arrayBuffer());
}

type BadgeNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

function updateWebAppBadge(state: AppBadgeState): void {
  const nav = navigator as BadgeNavigator;
  if (state.mentions > 0) {
    if (typeof nav.setAppBadge === 'function') void nav.setAppBadge(state.mentions).catch(() => undefined);
    return;
  }
  if (state.hasNotifications) {
    if (typeof nav.setAppBadge === 'function') void nav.setAppBadge().catch(() => undefined);
    return;
  }
  if (typeof nav.clearAppBadge === 'function') void nav.clearAppBadge().catch(() => undefined);
}

let faviconInstalled = false;

export function installWebBadge(): void {
  if (faviconInstalled || typeof document === 'undefined') return;
  faviconInstalled = true;
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) return;
  const originalHref = link.getAttribute('href') ?? '/icons/favicon-32.png';
  let currentKey = '';
  let request = 0;
  createRoot(() => {
    createEffect(() => {
      const state = appBadgeState();
      const key = `${state.mentions}:${state.hasNotifications}`;
      if (key === currentKey) return;
      currentKey = key;
      updateWebAppBadge(state);
      const badge = state.mentions > 0 ? state.mentions : state.hasNotifications ? 0 : null;
      const currentRequest = ++request;
      void faviconUrl(badge)
        .then((href) => {
          if (currentRequest === request) link.setAttribute('href', href);
        })
        .catch(() => {
          if (currentRequest === request) link.setAttribute('href', originalHref);
        });
    });
  });
}
