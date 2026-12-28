import type { Component } from 'solid-js';
import { createEffect, createSignal, on, Show } from 'solid-js';
import { appealBan, MAX_BAN_APPEAL } from '../api/banAppeals';
import { auth } from '../stores/auth';
import { banNotice, setBanNotice } from '../stores/banAppeal';
import { appDialogActions, zLayer } from '../theme/appChrome';
import { formatDate, t } from '../i18n';
import { Button } from './ui/Button';
import { ResponsiveDialog } from './ui/ResponsiveDialog';
import { Textarea } from './ui/Textarea';

/** Tells someone they are banned from a space and takes their one appeal. Mounted once. */
export const BanAppealDialog: Component = () => {
  const [text, setText] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');

  createEffect(
    on(
      () => banNotice()?.ref,
      () => {
        setText('');
        setError('');
      },
    ),
  );

  function close() {
    if (!busy()) setBanNotice(null);
  }

  async function submit(e: Event) {
    e.preventDefault();
    const notice = banNotice();
    const body = text().trim();
    if (!notice || !body || busy()) return;
    setBusy(true);
    setError('');
    try {
      const ban = await appealBan(notice.ref, body);
      setBanNotice({ ...notice, ban });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('banAppeal.sendFailed'));
    } finally {
      setBusy(false);
    }
  }

  const description = () => {
    const ban = banNotice()?.ban;
    if (ban?.appeal === 'denied') return t('banAppeal.denied');
    if (ban?.appeal === 'open') return t('banAppeal.open', { date: formatDate(ban.appeal_at ?? new Date(), { dateStyle: 'medium' }) });
    return t('banAppeal.body');
  };

  return (
    <Show when={auth.token ? banNotice() : null}>
      {(notice) => (
        <ResponsiveDialog
          size="sm"
          zClass={zLayer.confirm}
          onClose={close}
          dismissible={!busy()}
          title={t('banAppeal.title', { name: notice().name })}
          description={description()}
          icon="fa-solid fa-ban"
          tone="danger"
        >
          <Show when={notice().ban.until}>
            <p class="mb-4 text-sm text-foreground">{t('banAppeal.until', { date: formatDate(notice().ban.until!, { dateStyle: 'medium', timeStyle: 'short' }) })}</p>
          </Show>
          <Show
            when={!notice().ban.appeal}
            fallback={
              <div class={appDialogActions}>
                <Button onClick={close} data-autofocus>
                  {t('common.close')}
                </Button>
              </div>
            }
          >
            <form onSubmit={(e) => void submit(e)} class="space-y-4" data-ban-appeal>
              <Textarea
                label={t('banAppeal.label')}
                placeholder={t('banAppeal.placeholder')}
                rows={5}
                maxLength={MAX_BAN_APPEAL}
                value={text()}
                disabled={busy()}
                error={error() || undefined}
                onInput={(e) => setText(e.currentTarget.value)}
              />
              <div class={appDialogActions}>
                <Button type="button" variant="outline" onClick={close} disabled={busy()}>
                  {t('common.close')}
                </Button>
                <Button type="submit" disabled={!text().trim()} loading={busy()}>
                  {t('banAppeal.send')}
                </Button>
              </div>
            </form>
          </Show>
        </ResponsiveDialog>
      )}
    </Show>
  );
};
