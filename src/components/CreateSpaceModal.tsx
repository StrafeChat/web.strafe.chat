import { Icon } from './ui/Icon';
import type { Component } from 'solid-js';
import { createSignal, Show } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { createSpace, inviteCodeFromInput, type DiscordTemplatePreview } from '../api/spaces';
import { addOrUpdateSpace } from '../stores/spaces';
import { instance } from '../stores/instance';
import { DiscordTemplatePicker } from './DiscordTemplatePicker';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { ResponsiveDialog } from './ui/ResponsiveDialog';
import { appDialogActions } from '../theme/appChrome';
import { t } from '../i18n';

interface CreateSpaceModalProps {
  open: boolean;
  onClose: () => void;
}

export const CreateSpaceModal: Component<CreateSpaceModalProps> = (props) => {
  const navigate = useNavigate();
  const [name, setName] = createSignal('');
  const [description, setDescription] = createSignal('');
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal('');
  // "Have an invite?": a code, a code@instance, or a pasted invite link from any Strafe
  // instance - all land on the invite page, which previews and joins.
  const [invite, setInvite] = createSignal('');
  const [inviteError, setInviteError] = createSignal('');
  // Starting from a Discord template: the picker is open, and the preview it settled on.
  const [useTemplate, setUseTemplate] = createSignal(false);
  const [template, setTemplate] = createSignal<DiscordTemplatePreview | null>(null);

  function onTemplate(p: DiscordTemplatePreview | null) {
    setTemplate(p);
    // The template's own name fills an empty name field, and is still the person's to change.
    if (p && !name().trim()) setName(p.name);
  }

  function closeTemplate() {
    setUseTemplate(false);
    setTemplate(null);
  }

  function handleJoin(e: Event) {
    e.preventDefault();
    const code = inviteCodeFromInput(invite());
    if (!code) {
      setInviteError(t('createSpace.invalidInvite'));
      return;
    }
    props.onClose();
    setInvite('');
    setInviteError('');
    navigate(`/invite/${encodeURIComponent(code)}`);
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();
    const n = name().trim();
    setError('');
    if (!n) {
      setError(t('common.nameRequired'));
      return;
    }
    setLoading(true);
    try {
      const tpl = useTemplate() ? template() : null;
      const space = await createSpace({
        name: n,
        description: description().trim() || undefined,
        ...(tpl && { template: { source: 'discord' as const, code: tpl.code } }),
      });
      addOrUpdateSpace(space);
      props.onClose();
      setName('');
      setDescription('');
      closeTemplate();
      navigate(`/spaces/${space.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('createSpace.failed'));
    } finally {
      setLoading(false);
    }
  }

  function handleClose() {
    if (!loading()) {
      props.onClose();
      setError('');
      setName('');
      setDescription('');
      closeTemplate();
    }
  }

  return (
    <Show when={props.open}>
      <ResponsiveDialog
        size="md"
        onClose={handleClose}
        dismissible={!loading()}
        title={t('home.createSpace')}
        description={t('createSpace.description')}
      >
        <form onSubmit={handleSubmit} class="flex flex-col gap-4">
          <Input
            id="create-space-name"
            label={t('common.name')}
            type="text"
            value={name()}
            onInput={(e) => {
              setName(e.currentTarget.value);
              setError('');
            }}
            placeholder={t('createSpace.namePlaceholder')}
            maxLength={100}
            disabled={loading()}
            error={error() || undefined}
            autofocus
          />
          <Input
            id="create-space-desc"
            label={t('createSpace.descriptionLabel')}
            type="text"
            value={description()}
            onInput={(e) => setDescription(e.currentTarget.value)}
            placeholder={t('createSpace.descriptionPlaceholder')}
            maxLength={500}
            disabled={loading()}
          />
          <Show when={instance.discordTemplates}>
            <Show
              when={useTemplate()}
              fallback={
                <button
                  type="button"
                  class="flex items-center gap-2 self-start text-sm font-medium text-primary hover:underline disabled:opacity-50"
                  onClick={() => setUseTemplate(true)}
                  disabled={loading()}
                  data-discord-template-open
                >
                  <Icon class="fa-brands fa-discord" aria-hidden="true" />
                  {t('createSpace.template.start')}
                </button>
              }
            >
              <div class="flex flex-col gap-2 rounded-lg border border-border p-3">
                <DiscordTemplatePicker disabled={loading()} onChange={onTemplate} />
                <button
                  type="button"
                  class="self-start text-xs text-muted-foreground hover:text-foreground hover:underline disabled:opacity-50"
                  onClick={closeTemplate}
                  disabled={loading()}
                >
                  {t('createSpace.template.remove')}
                </button>
              </div>
            </Show>
          </Show>
          <div class={appDialogActions}>
            <Button type="button" variant="outline" onClick={handleClose} disabled={loading()}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={loading()} disabled={!name().trim() || (useTemplate() && !template())}>
              {t('createSpace.submit')}
            </Button>
          </div>
        </form>
        <form onSubmit={handleJoin} class="mt-5 flex flex-col gap-2 border-t border-border pt-4">
          <Input
            id="join-space-invite"
            label={t('createSpace.haveInvite')}
            type="text"
            value={invite()}
            onInput={(e) => {
              setInvite(e.currentTarget.value);
              setInviteError('');
            }}
            placeholder={t('createSpace.invitePlaceholder')}
            disabled={loading()}
            error={inviteError() || undefined}
            autocomplete="off"
          />
          <div class="flex justify-end">
            <Button type="submit" variant="outline" disabled={!invite().trim() || loading()}>
              {t('createSpace.joinWithInvite')}
            </Button>
          </div>
        </form>
      </ResponsiveDialog>
    </Show>
  );
};
