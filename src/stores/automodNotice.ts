import { createStore } from 'solid-js/store';
import type { AutomodWarning } from '../api/automod';
import { t } from '../i18n';

/** What automod had to say about the last thing you sent in a room, though it let it through. */
const [notices, setNotices] = createStore<Record<string, AutomodWarning | undefined>>({});

export function noteAutomodWarning(roomId: string, warning: AutomodWarning | undefined) {
  if (warning || notices[roomId]) setNotices(roomId, warning);
}

export function automodWarningText(roomId: string | undefined): string {
  const w = roomId ? notices[roomId] : undefined;
  if (!w) return '';
  const line = t(w.rule === 'links' ? 'automodRules.warnedLinks' : 'automodRules.warnedWords');
  return w.notice ? `${line} ${t('errors.api.automodNotice', { notice: w.notice })}` : line;
}
