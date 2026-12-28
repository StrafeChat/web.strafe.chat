import type { Component } from 'solid-js';
import { createSignal, Show } from 'solid-js';
import { banSpaceMember } from '../../../api/spaces';
import { BAN_CHOICES, durationOptions } from '../../../lib/durations';
import { Button } from '../../ui/Button';
import { MenuSelect } from '../../ui/MenuSelect';
import { Textarea } from '../../ui/Textarea';
import { ResponsiveDialog } from '../../ui/ResponsiveDialog';
import { appDialogActions, zLayer } from '../../../theme/appChrome';
import { t } from '../../../i18n';

interface Props {
  spaceId: string;
  target: { id: string; name: string } | null;
  onClose: () => void;
  onBanned: (userId: string) => void;
}

/** Ban a member, for good or for a while, with an optional reason (shown in the bans tab and audit log). */
export const BanMemberDialog: Component<Props> = (props) => {
  const [reason, setReason] = createSignal('');
  const [duration, setDuration] = createSignal('0');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');

  function close() {
    if (busy()) return;
    setReason('');
    setDuration('0');
    setError('');
    props.onClose();
  }

  async function submit(e: Event) {
    e.preventDefault();
    const target = props.target;
    if (!target) return;
    setBusy(true);
    setError('');
    try {
      await banSpaceMember(props.spaceId, target.id, reason().trim() || undefined, Number(duration()));
      props.onBanned(target.id);
      setReason('');
      setDuration('0');
      props.onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('spaceSettings.members.banFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Show when={props.target}>
      {(target) => (
        <ResponsiveDialog
          size="sm"
          zClass={zLayer.modalStacked}
          onClose={close}
          dismissible={!busy()}
          title={t('spaceSettings.members.banTitle', { name: target().name })}
          description={t('spaceSettings.members.banBody')}
          icon="fa-solid fa-ban"
          tone="danger"
        >
          <form onSubmit={(e) => void submit(e)} class="space-y-4">
            <MenuSelect
              label={t('spaceSettings.members.banLasts')}
              value={duration()}
              options={[{ value: '0', label: t('spaceSettings.members.banForever') }, ...durationOptions(BAN_CHOICES)]}
              onValueChange={setDuration}
              disabled={busy()}
            />
            <Textarea
              label={t('spaceSettings.members.banReason')}
              placeholder={t('spaceSettings.members.banReasonPlaceholder')}
              rows={3}
              maxLength={512}
              value={reason()}
              disabled={busy()}
              error={error() || undefined}
              onInput={(e) => setReason(e.currentTarget.value)}
              autofocus
            />
            <div class={appDialogActions}>
              <Button type="button" variant="outline" onClick={close} disabled={busy()}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="destructive" loading={busy()}>
                {t('room.members.ban')}
              </Button>
            </div>
          </form>
        </ResponsiveDialog>
      )}
    </Show>
  );
};
