import { createStore } from 'solid-js/store';

const STORAGE_KEY = 'strafe_settings';

export type SettingsData = {
  /** Automatically appear idle after five minutes without interaction with this app. */
  automaticIdle: boolean;
  messageCompact: boolean;
  membersPanelOpen: boolean;
  /** Reopen the last visited page when the app starts on "/". */
  restoreLastVisited: boolean;
  /** Browser spellcheck in the message composer. */
  spellcheck: boolean;
  /** Show link previews in end-to-end encrypted rooms (PMs, groups, E2EE channels). Off by
   * default: generating a preview means sending the link to the server to fetch, which the
   * server would otherwise never see in an encrypted room. Non-encrypted channels always
   * preview and ignore this. */
  linkPreviewsInEncrypted: boolean;
  /** Show the rich embeds bots attach to their messages. On by default; off leaves the text
   * (and every attachment) and drops the cards. */
  botEmbeds: boolean;
};

const DEFAULTS: SettingsData = {
  automaticIdle: true,
  messageCompact: false,
  membersPanelOpen: false,
  restoreLastVisited: false,
  spellcheck: true,
  linkPreviewsInEncrypted: false,
  botEmbeds: true,
};

function loadSettings(): SettingsData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SettingsData>;
      return {
        automaticIdle: typeof parsed.automaticIdle === 'boolean' ? parsed.automaticIdle : DEFAULTS.automaticIdle,
        messageCompact: parsed.messageCompact ?? DEFAULTS.messageCompact,
        membersPanelOpen: parsed.membersPanelOpen ?? DEFAULTS.membersPanelOpen,
        restoreLastVisited: parsed.restoreLastVisited ?? DEFAULTS.restoreLastVisited,
        spellcheck: parsed.spellcheck ?? DEFAULTS.spellcheck,
        linkPreviewsInEncrypted: parsed.linkPreviewsInEncrypted ?? DEFAULTS.linkPreviewsInEncrypted,
        botEmbeds: parsed.botEmbeds ?? DEFAULTS.botEmbeds,
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULTS };
}

export const [settings, setSettings] = createStore<SettingsData>(loadSettings());

function persistSettings(updates: Partial<SettingsData>) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const current = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
    Object.assign(current, updates);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
}

export function setMessageCompact(compact: boolean) {
  setSettings('messageCompact', compact);
  persistSettings({ messageCompact: compact });
}

export function setMembersPanelOpen(open: boolean) {
  setSettings('membersPanelOpen', open);
  persistSettings({ membersPanelOpen: open });
}

export function setRestoreLastVisited(on: boolean) {
  setSettings('restoreLastVisited', on);
  persistSettings({ restoreLastVisited: on });
}

export function setSpellcheck(on: boolean) {
  setSettings('spellcheck', on);
  persistSettings({ spellcheck: on });
}

export function setLinkPreviewsInEncrypted(on: boolean) {
  setSettings('linkPreviewsInEncrypted', on);
  persistSettings({ linkPreviewsInEncrypted: on });
}

export function setBotEmbeds(on: boolean) {
  setSettings('botEmbeds', on);
  persistSettings({ botEmbeds: on });
}

export function setAutomaticIdle(on: boolean) {
  setSettings('automaticIdle', on);
  persistSettings({ automaticIdle: on });
}
