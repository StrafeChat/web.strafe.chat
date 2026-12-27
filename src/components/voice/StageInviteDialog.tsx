import type { Component } from 'solid-js';
import { createEffect, createSignal, Show } from 'solid-js';
import { myVoiceState, setOnStage, voice } from '../../stores/voice';
import { spaces } from '../../stores/spaces';
import { stageAct } from '../../lib/voice/stage';
import { Button } from '../ui/Button';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { appDialogActions } from '../../theme/appChrome';
import { t } from '../../i18n';

/**
 * A moderator invited us on stage: ask. Nobody goes up without saying yes, and dismissing it
 * declines. Only the device that is in the call asks.
 */
export const StageInviteDialog: Component = () => {
  const [busy, setBusy] = createSignal(false);
  const invited = () => {
    const st = myVoiceState();
    return voice.session.status === 'connected' && !!st?.invited_to_speak && !st.speaker;
  };
  const roomName = () => {
    const { spaceId, roomId } = voice.session;
    return (spaceId && spaces.spaceRoomsBySpaceId[spaceId]?.find((r) => r.id === roomId)?.name) || t('space.defaultRoom');
  };
  createEffect(() => {
    if (!invited()) setBusy(false);
  });

  async function answer(yes: boolean) {
    const roomId = voice.session.roomId;
    if (!roomId || busy()) return;
    setBusy(true);
    await stageAct(() => setOnStage(roomId, yes));
    setBusy(false);
  }

  return (
    <Show when={invited()}>
      <ResponsiveDialog
        size="sm"
        icon="fa-solid fa-microphone-stage"
        title={t('voice.stage.inviteTitle')}
        description={t('voice.stage.inviteBody', { room: roomName() })}
        onClose={() => void answer(false)}
        dismissible={!busy()}
      >
        <div class={appDialogActions} data-stage-invite>
          <Button variant="outline" disabled={busy()} onClick={() => void answer(false)}>
            {t('voice.stage.inviteDecline')}
          </Button>
          <Button loading={busy()} onClick={() => void answer(true)}>
            {t('voice.stage.goOnStage')}
          </Button>
        </div>
      </ResponsiveDialog>
    </Show>
  );
};
