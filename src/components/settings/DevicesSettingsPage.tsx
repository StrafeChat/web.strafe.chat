import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createSignal, onMount, For, Show } from 'solid-js';
import { getBackupVersion, listOwnDevices, revokeDevice, type DeviceInfo } from '../../api/devices';
import { E2eeStoreUnusableError, getMachine, getCurrentDeviceId } from '../../lib/e2ee/machine';
import { setRecoveryPrompt } from '../../stores/recoveryPrompt';
import { getOwnFingerprint, getBackupStatus, hasLegacyPinBackup, type BackupStatus } from '../../lib/e2ee';
import {
  importLegacyWithPrompt,
  regenerateBackupWithPrompt,
  removePassphraseWithPrompt,
  restoreWithPrompt,
  setPassphraseWithPrompt,
  setupBackupWithIntro,
} from '../../stores/e2eeBackup';
import { confirmDialog } from '../../stores/confirmDialog';
import { auth } from '../../stores/auth';
import { instance } from '../../stores/instance';
import { Button } from '../ui/Button';
import { settingsRowIcon, settingsRowShell, settingsSectionTitle } from './settingsChrome';
import { formatDate, t } from '../../i18n';

const rowShell = settingsRowShell;
const rowIcon = settingsRowIcon;
const sectionTitle = settingsSectionTitle;

function registeredAt(iso: string): string {
  return formatDate(iso, { dateStyle: 'medium', timeStyle: 'short' }) || iso;
}

export const DevicesSettingsPage: Component = () => {
  const [ownFingerprint, setOwnFingerprint] = createSignal('');
  const [devices, setDevices] = createSignal<DeviceInfo[]>([]);
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal('');
  const [revokingId, setRevokingId] = createSignal('');
  // The device just removed has not been used since devices record their sign-in: it is only
  // signed out when it next connects, and the person removing a lost phone should know.
  const [signsOutLater, setSignsOutLater] = createSignal(false);
  const [backup, setBackup] = createSignal<BackupStatus | null>(null);
  const [legacyBackup, setLegacyBackup] = createSignal(false);
  const [backupBusy, setBackupBusy] = createSignal(false);
  const [backupError, setBackupError] = createSignal('');
  const [copied, setCopied] = createSignal(false);
  // The engine could not open this device's store: the safety-number row says so and offers
  // the reset dialog, instead of a dash and a backup that is forever "checking".
  const [storeError, setStoreError] = createSignal<E2eeStoreUnusableError | null>(null);
  // A Restore whose code did not open the current backup may have opened the retained
  // previous one instead (lib/e2ee restoreKeyBackup). The current version then still counts
  // as untrusted, and the row should say what happened rather than ask for the code again.
  // Holds when the current version was created, which is when the one just opened was
  // replaced; cleared by every backup action so it can never describe a stale state.
  const [restoredPreviousAt, setRestoredPreviousAt] = createSignal<string | null>(null);

  const thisDeviceId = () => getCurrentDeviceId();

  async function refresh() {
    const userId = auth.user?.id;
    setLoading(true);
    setError('');
    setRestoredPreviousAt(null);
    try {
      const [list, legacy] = await Promise.all([listOwnDevices(), hasLegacyPinBackup().catch(() => false)]);
      setDevices(list);
      setLegacyBackup(legacy);
      if (userId) {
        const machine = await getMachine(userId);
        setOwnFingerprint(await getOwnFingerprint(machine));
        setBackup(await getBackupStatus(userId).catch(() => null));
      }
    } catch (e) {
      console.error('[e2ee] failed to load devices', e);
      if (e instanceof E2eeStoreUnusableError) setStoreError(e);
      else setError(t('settings.devices.loadFailed'));
    } finally {
      setLoading(false);
    }
  }

  function openStoreReset() {
    const err = storeError();
    if (err) setRecoveryPrompt('e2eeStoreError', { store: err.storeName, detail: err.detail });
  }

  onMount(refresh);

  /** Run one of the backup flows, then re-read the status so the row reflects the result. */
  async function runBackupAction(action: (userId: string) => Promise<unknown>) {
    const userId = auth.user?.id;
    if (!userId) return;
    setBackupError('');
    setBackupBusy(true);
    setRestoredPreviousAt(null);
    try {
      await action(userId);
      setBackup(await getBackupStatus(userId).catch(() => null));
      setLegacyBackup(await hasLegacyPinBackup().catch(() => false));
    } catch (e) {
      console.error('[e2ee] backup action failed', e);
      setBackupError(t('settings.devices.backupFailed'));
    } finally {
      setBackupBusy(false);
    }
  }

  async function restore(userId: string) {
    if ((await restoreWithPrompt(userId)) === null) return;
    const info = await getBackupVersion().catch(() => null);
    setRestoredPreviousAt(info?.created_at ?? null);
  }

  const backupSummary = () => {
    const status = backup();
    if (!status) return loading() ? t('settings.devices.backupChecking') : t('settings.devices.backupUnknown');
    // The badge says On or Off; the sentence says what that means.
    return status.exists ? t('settings.devices.backupOnDetail') : t('settings.devices.backupOffDetail');
  };

  async function handleRevoke(device: DeviceInfo) {
    if (device.device_id === thisDeviceId()) return;
    const ok = await confirmDialog({
      title: t('settings.devices.revokeTitle'),
      body: t('settings.devices.revokeConfirm'),
      confirmLabel: t('settings.devices.revoke'),
      tone: 'danger',
      icon: 'fa-solid fa-display',
    });
    if (!ok) return;
    setRevokingId(device.device_id);
    setError('');
    setSignsOutLater(false);
    try {
      const res = await revokeDevice(device.device_id);
      setSignsOutLater(res?.session === 'unknown');
      setDevices((prev) => prev.filter((d) => d.device_id !== device.device_id));
    } catch (e) {
      console.error('[e2ee] failed to revoke device', e);
      setError(t('settings.devices.revokeFailed'));
    } finally {
      setRevokingId('');
    }
  }

  async function copyFingerprint() {
    const fp = ownFingerprint();
    if (!fp) return;
    try {
      await navigator.clipboard.writeText(fp);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  }

  return (
    <div class="max-w-3xl space-y-8">
      <section class="space-y-3">
        <h3 class={sectionTitle}>{t('settings.devices.codeTitle')}</h3>
        <div class={rowShell}>
          <div class={rowIcon}>
            <Icon class="fa-solid fa-fingerprint text-sm" aria-hidden="true" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-[15px] font-semibold text-foreground">{t('settings.devices.safetyNumber')}</p>
            <p class="mt-0.5 break-all font-mono text-xs leading-snug text-muted-foreground" dir="ltr">
              {ownFingerprint() || (loading() ? t('common.loading') : '—')}
            </p>
            <p class="mt-1.5 text-xs leading-snug text-muted-foreground">{t('settings.devices.safetyHint')}</p>
            <Show when={storeError()}>
              <p class="mt-2 text-xs leading-snug text-destructive" role="alert">
                {t('settings.devices.storeUnusable')}
              </p>
            </Show>
          </div>
          <Show
            when={storeError()}
            fallback={
              <Button size="sm" variant="outline" class="shrink-0" disabled={!ownFingerprint()} onClick={copyFingerprint}>
                <Icon class={`fa-solid ${copied() ? 'fa-check' : 'fa-copy'} text-xs`} aria-hidden="true" />
                {copied() ? t('common.copied') : t('common.copy')}
              </Button>
            }
          >
            <Button size="sm" variant="outline" class="shrink-0" onClick={openStoreReset}>
              {t('e2ee.storeReset')}
            </Button>
          </Show>
        </div>
      </section>

      <section class="space-y-3">
        <h3 class={sectionTitle}>{t('settings.devices.backupTitle')}</h3>
        {/* A card rather than a settings row: the backup has several lines to say and up to
            four actions, and squeezed into one row the actions took the width and left the text a
            word wide. Text on top at full width, actions on their own line underneath. */}
        <div class="rounded-xl border border-border bg-muted/20" data-backup-card>
          <div class="flex items-start gap-4 px-4 pt-4">
            <div class={rowIcon}>
              <Icon class="fa-solid fa-key text-sm" aria-hidden="true" />
            </div>
            <div class="min-w-0 flex-1 space-y-1.5">
              <div class="flex flex-wrap items-center gap-2">
                <p class="text-[15px] font-semibold text-foreground">{t('settings.devices.backupName')}</p>
                <Show when={backup()}>
                  {(b) => (
                    <span
                      class={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        b().exists ? 'bg-emerald-500/15 text-emerald-400' : 'bg-warning/15 text-amber-400'
                      }`}
                    >
                      {b().exists ? t('settings.devices.backupBadgeOn') : t('settings.devices.backupBadgeOff')}
                    </span>
                  )}
                </Show>
              </div>
              <p class="text-sm leading-snug text-muted-foreground">{backupSummary()}</p>
              <Show when={backup()?.exists}>
                <ul class="space-y-1 pt-0.5 text-xs text-muted-foreground">
                  {/* `n`, not `count`: i18next reads `count` as a plural selector, and these are
                      label-plus-number lines that need no agreement in any locale. */}
                  <li class="flex items-center gap-2">
                    <Icon class="fa-solid fa-box-archive w-3.5 text-center text-[11px]" aria-hidden="true" />
                    <span>
                      {t('settings.devices.backupSaved', { n: backup()?.backedUp ?? 0 })}
                      <Show when={(backup()?.pending ?? 0) > 0}>
                        {' · '}
                        {t('settings.devices.backupPending', { n: backup()?.pending ?? 0 })}
                      </Show>
                    </span>
                  </li>
                  <li class="flex items-center gap-2" data-backup-unlock>
                    <Icon class={`fa-solid ${backup()?.hasPassphrase ? 'fa-brain' : 'fa-key'} w-3.5 text-center text-[11px]`} aria-hidden="true" />
                    <span>{backup()?.hasPassphrase ? t('settings.devices.backupOpensWithBoth') : t('settings.devices.backupOpensWithCode')}</span>
                  </li>
                </ul>
              </Show>
              {/* The device thinks it has uploaded more than the backup holds. Saying so beats
                  reporting "On" over a backup that is quietly missing history. */}
              <Show when={backup()?.outOfSync}>
                <p class="text-xs leading-snug text-warning">{t('settings.devices.backupOutOfSync')}</p>
              </Show>
              {/* The server's backup was set up elsewhere and this device has no proof of whose
                  key it is; it uploads nothing until the recovery code confirms it. */}
              <Show when={backup()?.untrusted}>
                <Show
                  when={restoredPreviousAt()}
                  fallback={<p class="text-xs leading-snug text-warning">{t('settings.devices.backupUntrusted')}</p>}
                >
                  {(at) => (
                    <p class="text-xs leading-snug text-warning">
                      {t('settings.devices.backupPreviousRestored', { date: formatDate(at(), { dateStyle: 'medium' }) || at() })}
                    </p>
                  )}
                </Show>
              </Show>
              {backupError() && <p class="text-xs text-destructive">{backupError()}</p>}
            </div>
          </div>
          <div class="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 px-4 py-3">
            <Show
              when={backup()?.exists}
              fallback={
                <Button size="sm" loading={backupBusy()} onClick={() => runBackupAction((id) => setupBackupWithIntro(id, { startAtChoice: true }))}>
                  {t('settings.devices.backupSetup')}
                </Button>
              }
            >
              {/* Only useful on a device missing history the backup has - so it stays a
                  deliberate action here rather than a prompt the flow raises on its own. */}
              <Button size="sm" variant="outline" loading={backupBusy()} onClick={() => runBackupAction(restore)}>
                <Icon class="fa-solid fa-clock-rotate-left text-xs" aria-hidden="true" />
                {t('settings.devices.backupRestore')}
              </Button>
              {/* A passphrase is a second way into the same backup: adding, changing or removing
                  it never touches the backup or its recovery code. */}
              <Button size="sm" variant="outline" loading={backupBusy()} onClick={() => runBackupAction(setPassphraseWithPrompt)} data-backup-passphrase>
                <Icon class="fa-solid fa-brain text-xs" aria-hidden="true" />
                {backup()?.hasPassphrase ? t('settings.devices.backupChangePassphrase') : t('settings.devices.backupSetPassphrase')}
              </Button>
              <Show when={backup()?.hasPassphrase}>
                <Button size="sm" variant="ghost" loading={backupBusy()} onClick={() => runBackupAction(removePassphraseWithPrompt)}>
                  {t('settings.devices.backupRemovePassphrase')}
                </Button>
              </Show>
              {/* Last and set apart: it starts a new backup with a new code. */}
              <Button size="sm" variant="ghost" class="ms-auto" loading={backupBusy()} onClick={() => runBackupAction(regenerateBackupWithPrompt)}>
                {t('settings.devices.backupReplace')}
              </Button>
            </Show>
          </div>
        </div>

        {/* Only for accounts that predate the current scheme, and only until it is dealt with. */}
        <Show when={legacyBackup()}>
          <div class={rowShell}>
            <div class={rowIcon}>
              <Icon class="fa-solid fa-clock-rotate-left text-sm" aria-hidden="true" />
            </div>
            <div class="min-w-0 flex-1">
              <p class="text-[15px] font-semibold text-foreground">{t('settings.devices.legacyTitle')}</p>
              <p class="mt-0.5 text-xs leading-snug text-muted-foreground">{t('settings.devices.legacyBody')}</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              class="shrink-0"
              loading={backupBusy()}
              onClick={() => runBackupAction((id) => importLegacyWithPrompt(id))}
            >
              {t('settings.devices.legacyImport')}
            </Button>
          </div>
        </Show>
      </section>

      <section class="space-y-3">
        <h3 class={sectionTitle}>{t('settings.devices.devicesTitle')}</h3>
        <Show when={instance.deviceIdleDays > 0}>
          <p class="text-xs leading-snug text-muted-foreground">
            {t('settings.devices.idleHint', { n: instance.deviceIdleDays })}
          </p>
        </Show>
        {error() && <p class="text-xs text-destructive">{error()}</p>}
        <Show when={signsOutLater()}>
          <p class="text-xs leading-snug text-muted-foreground" role="status">
            {t('settings.devices.signsOutLater')}
          </p>
        </Show>
        <Show when={!loading()} fallback={<p class="text-sm text-muted-foreground">{t('common.loading')}</p>}>
          <div class="space-y-2">
            <For each={devices()}>
              {(d) => {
                const isThisDevice = () => d.device_id === thisDeviceId();
                return (
                  <div class={rowShell}>
                    <div class={rowIcon}>
                      <Icon class="fa-solid fa-display text-sm" aria-hidden="true" />
                    </div>
                    <div class="min-w-0 flex-1">
                      <p class="flex items-center gap-2 text-[15px] font-semibold text-foreground">
                        {t('settings.devices.deviceLabel', { id: d.device_id })}
                        <Show when={isThisDevice()}>
                          <span class="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                            {t('settings.devices.thisDevice')}
                          </span>
                        </Show>
                      </p>
                      <p class="mt-0.5 text-xs leading-snug text-muted-foreground">
                        {t('settings.devices.statusLine', {
                          status: d.has_keys ? t('settings.devices.active') : t('settings.devices.notSetUp'),
                          date: registeredAt(d.created_at),
                        })}
                      </p>
                    </div>
                    <Show when={!isThisDevice()}>
                      <Button
                        size="sm"
                        variant="outline"
                        class="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        loading={revokingId() === d.device_id}
                        onClick={() => handleRevoke(d)}
                      >
                        {t('settings.devices.revoke')}
                      </Button>
                    </Show>
                  </div>
                );
              }}
            </For>
            <Show when={devices().length === 0}>
              <p class="text-sm text-muted-foreground">{t('settings.devices.none')}</p>
            </Show>
          </div>
        </Show>
      </section>
    </div>
  );
};
