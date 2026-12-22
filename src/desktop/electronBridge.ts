/**
 * The contract between the web client and the Linux desktop shell (Electron, in
 * StrafeChat/desktop `electron/`). The shell's preload script exposes exactly this object as
 * `window.strafeDesktop`; the Tauri shell (Windows, macOS) is reached through
 * `@tauri-apps/api` instead, and `native.ts` hides which one is underneath.
 *
 * Why two shells: Linux webviews (WebKitGTK) have no WebRTC engine fit for encrypted calls,
 * so the Linux app runs the same client on Chromium. See desktop/docs/linux-voice.md.
 *
 * Changing this interface means changing `electron/preload.js` in the desktop repository in
 * the same release: bump `version` when a member's meaning changes.
 */

import type { DesktopPrefs, DiscordPresence, GameActivity, GameRow, GamesState, GlobalShortcut, GlobalShortcutsInfo, GlobalShortcutsResult, ListeningTrack, MusicState, RunningProgram } from './native';

export interface ScreenSource {
  /** Opaque id to hand back to `screen.choose`. */
  id: string;
  name: string;
  kind: 'screen' | 'window';
  /** A small preview as a data: URL (may be empty when the system gave none). */
  thumbnail: string;
  /** The window's application icon as a data: URL, when there is one. */
  appIcon?: string;
}

/** What the Wayland portal can be asked for (see `screen.preparePortal`). */
export type PortalMode = 'screen' | 'window' | 'last';

export interface PortalInfo {
  /** The source shared last while the app has been running, to offer again. */
  last: { kind: 'screen' | 'window' } | null;
}

export interface UpdateInfo {
  version: string;
  notes: string;
}

export interface ElectronDesktopBridge {
  readonly kind: 'electron';
  /** Bumped when a member below changes meaning. */
  readonly version: 1;
  readonly platform: 'linux' | 'windows' | 'mac';
  /** The installed app's version (what Settings -> Desktop shows). */
  readonly appVersion: string;
  /** True in a popup window (the OAuth consent page), false in the main window. */
  readonly isPopup: boolean;

  /** The page has painted: show the window, unless this was a `--minimized` login launch. */
  ready(): void;
  /** Bring the main window forward (from a notification, say). */
  show(): void;

  window: {
    minimize(): void;
    toggleMaximize(): void;
    /** Main window: quit or hide to the tray, as Settings say. Popup: close it. */
    close(): void;
    isMaximized(): Promise<boolean>;
    isFocused(): Promise<boolean>;
    /** Calls back with the maximised state whenever it changes; returns the unsubscribe. */
    onMaximizeChange(cb: (maximized: boolean) => void): () => void;
    /** Flash the taskbar entry when the window is not focused. */
    requestAttention(): void;
    /** Open an in-app page (a path such as `/oauth2/authorize?...`) in its own window. */
    openPopup(path: string, opts: { width?: number; height?: number; title?: string }): void;
  };

  /** http(s) and mailto links open in the system browser / mail client; anything else is refused. */
  openExternal(url: string): Promise<void>;
  /** Unread mentions on the launcher icon (where the desktop supports a count). */
  setBadgeCount(count: number): void;
  /** A native notification; clicking it brings the main window forward. */
  notify(title: string, body?: string): void;

  /** The accounts file (accounts.json, owner-only), as the client stored it; null when none. */
  accounts: { load(): Promise<unknown>; save(value: unknown): Promise<void> };
  /** prefs.json - the same file and shape the Tauri shell keeps. */
  prefs: { load(): Promise<DesktopPrefs>; save(prefs: DesktopPrefs): Promise<void> };
  /** Start at login (an XDG autostart entry launching with `--minimized`). */
  autostart: { isEnabled(): Promise<boolean>; enable(): Promise<void>; disable(): Promise<void> };
  discord: {
    /** What Discord shows under "Playing Strafe"; the shell decides whether to show it at all. */
    set(presence: DiscordPresence): void;
    /** False when this build carries no Discord application ID. */
    available(): Promise<boolean>;
  };

  /** Delete the app origin's IndexedDB and relaunch. Never resolves on success. */
  wipeStorageAndRestart(): Promise<void>;

  updater: {
    /** Null when up to date; rejects (with a readable message) when it cannot check. */
    check(): Promise<UpdateInfo | null>;
    /** Download and verify the update `check` found, reporting 0-100. */
    download(onProgress: (percent: number) => void): Promise<void>;
    /** Install what `download` fetched and relaunch. May show the system's password prompt
     * (deb/rpm installs go through pkexec). Rejects if installing failed. */
    install(): Promise<void>;
  };

  screen: {
    /** What can be shared, for the app's own picker - or null when the system shows its own
     * picker (Wayland: the desktop portal), in which case just call getDisplayMedia. */
    sources(): Promise<ScreenSource[] | null>;
    /** The source the next getDisplayMedia call shares. */
    choose(id: string): Promise<void>;
    /** Wayland only (null elsewhere): whether there is a last pick to share again. Optional:
     * a shell from before it has none, and the portal then lists everything as before. */
    portal?(): Promise<PortalInfo | null>;
    /** What the next getDisplayMedia asks the portal for: one kind, or the last pick again. */
    preparePortal?(mode: PortalMode): Promise<void>;
  };

  /**
   * Game detection ("Playing X"), over `strafe:games:*`. Optional: a shell from before it has
   * no such member, and the page then shows no game features. Main window only. Rejections
   * carry a readable message. Additive, so `version` stays 1.
   */
  games?: {
    /** strafe:games:getState - never scans. `share` is for the active account. */
    getState(): Promise<GamesState>;
    /** strafe:games:setShare - `account` is the desktop account id (`domain:userId`). */
    setShare(on: boolean, account: string): Promise<void>;
    /** strafe:games:setHidden */
    setHidden(key: string, hidden: boolean): Promise<void>;
    /** strafe:games:rename - null goes back to the detected name. */
    rename(key: string, name: string | null): Promise<void>;
    /** strafe:games:running - opaque ids and file names only. */
    runningPrograms(): Promise<RunningProgram[]>;
    /** strafe:games:add - `id` from runningPrograms. */
    add(id: string, name: string): Promise<GameRow>;
    /** strafe:games:remove - user-added games only. */
    remove(key: string): Promise<void>;
    /** strafe:games:activity, pushed to the main window on change; returns the unsubscribe. */
    onActivityChanged(cb: (activity: GameActivity | null) => void): () => void;
  };

  /**
   * What is playing in the system's media players ("Listening to X"), over `strafe:music:*`.
   * Optional like `games`; main window only. Off per account until turned on, and while off
   * the shell does not look.
   */
  music?: {
    /** strafe:music:getState - `share` is for the active account. */
    getState(): Promise<MusicState>;
    /** strafe:music:setShare */
    setShare(on: boolean, account: string): Promise<void>;
    /** strafe:music:listening, pushed to the main window on change; returns the unsubscribe. */
    onListeningChanged(cb: (track: ListeningTrack | null) => void): () => void;
  };

  /**
   * Voice shortcuts that work while another window has focus, over `strafe:shortcuts:*`.
   * Optional like `games`; main window only. Additive, so `version` stays 1.
   */
  shortcuts?: {
    /** strafe:shortcuts:info - null when this desktop offers no way to do it. */
    info(): Promise<GlobalShortcutsInfo | null>;
    /** strafe:shortcuts:set - replaces the whole set; [] listens for nothing. */
    set(shortcuts: GlobalShortcut[]): Promise<GlobalShortcutsResult>;
    /** strafe:shortcuts:trigger, pushed to the main window; returns the unsubscribe. */
    onTrigger(cb: (id: string, down: boolean) => void): () => void;
  };

  /**
   * Single sign-on's way back into the app (RFC 8252 loopback): the system browser finishes
   * at the instance's /auth/sso/callback page, which forwards the code to
   * http://127.0.0.1:<port>/sso. Optional: a shell from before it has none, and the page then
   * asks for an update. Additive, so `version` stays 1.
   */
  sso?: {
    /** strafe:sso:listen - a one-shot listener on 127.0.0.1; resolves with its port. */
    listen(): Promise<number>;
    /** strafe:sso:wait - what the browser brought back (or null after ten minutes / cancel). */
    wait(port: number): Promise<SsoLoopbackResult | null>;
    /** strafe:sso:cancel - stop listening; a pending wait resolves null. */
    cancel(port: number): Promise<void>;
  };
}

/** The query the callback page forwarded to the loopback listener. */
export interface SsoLoopbackResult {
  code?: string;
  state?: string;
  error?: string;
}

declare global {
  interface Window {
    strafeDesktop?: ElectronDesktopBridge;
  }
}

/** The Electron shell's bridge, or null under Tauri or in a browser. */
export function electronBridge(): ElectronDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const b = window.strafeDesktop;
  return b && b.kind === 'electron' ? b : null;
}
