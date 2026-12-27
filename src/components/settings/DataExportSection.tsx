import type { Component } from 'solid-js';
import { createResource, createSignal, onCleanup, Show } from 'solid-js';
import { isApiError } from '../../api/ApiError';
import { requestDataExport } from '../../api/dataExport';
import { getTwoFactorStatus } from '../../api/twoFactor';
import { isDesktop } from '../../desktop/env';
import { openExternalUrl } from '../../desktop/native';
import { formatDate, t } from '../../i18n';
import { exportEncryptedMessages, type EncryptedExportResult } from '../../lib/encryptedExport';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { ssoOnlyAccount } from '../../stores/sso';
import { appDialogActions } from '../../theme/appChrome';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Icon } from '../ui/Icon';
import { Input } from '../ui/Input';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { settingsRowIcon, settingsRowShell, settingsSectionTitle } from './settingsChrome';
import { createSecondFactor, SecondFactorField } from './SecondFactorField';
import { SsoConfirmButton } from './SsoConfirmButton';

function save(url: string, fileName?: string) {
  const a = document.createElement('a');
  a.href = url;
  if (fileName) a.download = fileName;
  else {
    // The server answers with a file, so the new tab closes by itself - and should it answer
    // with an error, that shows there instead of in place of the app.
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 0);
}

/**
 * The server's half: everything it holds about the account, except what it cannot read or
 * must not hand out. Password (and second factor) first; then a link that works once.
 */
const AccountExportDialog: Component<{ onClose: () => void }> = (props) => {
  const [files, setFiles] = createSignal(true);
  const [password, setPassword] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [link, setLink] = createSignal<{ url: string; expiresAt: string } | null>(null);
  const [started, setStarted] = createSignal(false);
  // Only decides which code field to offer; the server is what asks for a code.
  const [status] = createResource(() => getTwoFactorStatus().catch(() => null));
  const factor = createSecondFactor(status);

  async function submit(secret: string) {
    if (!secret || busy() || !factor.ready()) return;
    setBusy(true);
    setError('');
    try {
      setLink(await requestDataExport({ password: secret, ...(await factor.prove()), files: files() }));
    } catch (err) {
      setError(factor.failed(err));
    }
    setBusy(false);
  }

  function download() {
    const url = link()!.url;
    if (isDesktop()) void openExternalUrl(url);
    else save(url);
    setStarted(true);
  }

  return (
    <ResponsiveDialog size="sm" onClose={props.onClose} closeButton dismissible={!busy()} title={t('settings.security.export.account.title')} icon="fa-solid fa-download">
      <Show
        when={link()}
        fallback={
          <form
            class="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(password());
            }}
          >
            <p class="text-sm text-muted-foreground">{t('settings.security.export.account.intro')}</p>
            <Checkbox checked={files()} onChange={setFiles} disabled={busy()} label={t('settings.security.export.files')} description={t('settings.security.export.account.filesHint')} />
            <SecondFactorField factor={factor} disabled={busy()} onEdit={() => setError('')} />
            <Show when={!ssoOnlyAccount()}>
              <Input
                type="password"
                autocomplete="current-password"
                label={t('settings.security.email.change.passwordLabel')}
                value={password()}
                onInput={(e) => {
                  setError('');
                  setPassword(e.currentTarget.value);
                }}
                disabled={busy()}
              />
            </Show>
            <Show when={error()}>
              <p class="text-xs text-destructive" role="alert">{error()}</p>
            </Show>
            <Show when={!ssoOnlyAccount()}>
              <Button type="submit" class="w-full" loading={busy()} disabled={busy() || !password() || !factor.ready()}>
                {t('settings.security.export.account.submit')}
              </Button>
            </Show>
            <SsoConfirmButton onToken={(token) => void submit(token)} disabled={busy()} divider={!ssoOnlyAccount()} />
          </form>
        }
      >
        {(l) => (
          <div class="space-y-4">
            <p class="text-sm text-muted-foreground" role="status">
              {started()
                ? t('settings.security.export.account.started')
                : t('settings.security.export.account.ready', { time: formatDate(l().expiresAt, { timeStyle: 'short' }) })}
            </p>
            <Show
              when={!started()}
              fallback={
                <Button class="w-full" variant="outline" onClick={props.onClose}>
                  {t('settings.security.export.done')}
                </Button>
              }
            >
              <Button class="w-full" onClick={download}>
                <Icon class="fa-solid fa-download text-xs" aria-hidden="true" />
                {t('settings.security.export.account.download')}
              </Button>
            </Show>
          </div>
        )}
      </Show>
    </ResponsiveDialog>
  );
};

/** This device's half: the person's own encrypted messages, decrypted here (lib/encryptedExport). */
const EncryptedExportDialog: Component<{ onClose: () => void }> = (props) => {
  const [files, setFiles] = createSignal(true);
  const [run, setRun] = createSignal<AbortController | null>(null);
  const [read, setRead] = createSignal(0);
  const [error, setError] = createSignal('');
  const [result, setResult] = createSignal<EncryptedExportResult | null>(null);
  onCleanup(() => run()?.abort());

  async function start() {
    const ctl = new AbortController();
    setRun(ctl);
    setRead(0);
    setError('');
    try {
      const res = await exportEncryptedMessages({ files: files(), signal: ctl.signal, onProgress: setRead });
      setResult(res);
      if (res.messages > 0) saveResult(res);
    } catch (err) {
      if (!ctl.signal.aborted) {
        console.error('[export] encrypted messages', err);
        setError((isApiError(err) && translateCaughtApiError(err, t).join(' ')) || t('settings.security.export.local.failed'));
      }
    }
    if (run() === ctl) setRun(null);
  }

  function saveResult(res: EncryptedExportResult) {
    const url = URL.createObjectURL(res.zip);
    save(url, res.fileName);
    // A large file is still being written after the click returns.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  return (
    <ResponsiveDialog size="sm" onClose={props.onClose} closeButton dismissible={!run()} title={t('settings.security.export.local.title')} icon="fa-solid fa-lock-open">
      <Show
        when={result()}
        fallback={
          <div class="space-y-4">
            <p class="text-sm text-muted-foreground">{t('settings.security.export.local.intro')}</p>
            <p class="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground">
              <Icon class="fa-solid fa-triangle-exclamation mt-0.5 text-warning" aria-hidden="true" />
              <span>{t('settings.security.export.local.warning')}</span>
            </p>
            <Checkbox checked={files()} onChange={setFiles} disabled={!!run()} label={t('settings.security.export.files')} description={t('settings.security.export.local.filesHint')} />
            <Show when={error()}>
              <p class="text-xs text-destructive" role="alert">{error()}</p>
            </Show>
            <Show when={run()}>
              <p class="text-sm text-muted-foreground tabular-nums" role="status">{t('settings.security.export.local.progress', { count: read() })}</p>
            </Show>
            <div class={appDialogActions}>
              <Button variant="ghost" onClick={() => (run() ? run()!.abort() : props.onClose())}>
                {t('common.cancel')}
              </Button>
              <Button loading={!!run()} onClick={() => void start()}>
                {t('settings.security.export.local.submit')}
              </Button>
            </div>
          </div>
        }
      >
        {(res) => (
          <div class="space-y-4">
            <div class="space-y-2 text-sm text-muted-foreground" role="status">
              <Show when={res().messages > 0 || res().unreadable === 0}>
                <p>{res().messages > 0 ? t('settings.security.export.local.saved', { count: res().messages }) : t('settings.security.export.local.none')}</p>
              </Show>
              <Show when={res().unreadable > 0}>
                <p>{t('settings.security.export.local.unreadable', { count: res().unreadable })}</p>
              </Show>
              <Show when={res().filesMissing > 0}>
                <p>{t('settings.security.export.local.filesMissing', { count: res().filesMissing })}</p>
              </Show>
            </div>
            <div class={appDialogActions}>
              <Show when={res().messages > 0}>
                <Button variant="ghost" onClick={() => saveResult(res())}>
                  {t('settings.security.export.local.again')}
                </Button>
              </Show>
              <Button onClick={props.onClose}>{t('settings.security.export.done')}</Button>
            </div>
          </div>
        )}
      </Show>
    </ResponsiveDialog>
  );
};

/** Settings → Security → Your data: a copy of what the server holds, and of what only you can read. */
export const DataExportSection: Component = () => {
  const [open, setOpen] = createSignal<'account' | 'local' | null>(null);
  const row = (kind: 'account' | 'local', icon: string) => (
    <div class={`${settingsRowShell} flex-wrap`}>
      <div class={settingsRowIcon}>
        <Icon class={`fa-solid ${icon}`} aria-hidden="true" />
      </div>
      <div class="min-w-0 flex-1 basis-48">
        <p class="text-sm font-medium text-foreground">{t(`settings.security.export.${kind}.title`)}</p>
        <p class="text-xs text-muted-foreground">{t(`settings.security.export.${kind}.rowBody`)}</p>
      </div>
      <Button size="sm" variant="outline" onClick={() => setOpen(kind)}>
        {t(`settings.security.export.${kind}.open`)}
      </Button>
    </div>
  );
  return (
    <section class="space-y-2" data-export-section>
      <h3 class={settingsSectionTitle}>{t('settings.security.export.sectionTitle')}</h3>
      {row('account', 'fa-download')}
      {row('local', 'fa-lock-open')}
      <Show when={open() === 'account'}>
        <AccountExportDialog onClose={() => setOpen(null)} />
      </Show>
      <Show when={open() === 'local'}>
        <EncryptedExportDialog onClose={() => setOpen(null)} />
      </Show>
    </section>
  );
};
