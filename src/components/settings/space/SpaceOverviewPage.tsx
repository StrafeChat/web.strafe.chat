import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, on, Show } from 'solid-js';
import {
  patchSpace,
  uploadSpaceIcon,
  uploadSpaceBanner,
  removeSpaceBanner,
  type Space,
  type SpaceMember,
  type SpaceRoom,
} from '../../../api/spaces';
import { addOrUpdateSpace } from '../../../stores/spaces';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import { MenuSelect } from '../../ui/MenuSelect';
import { Textarea } from '../../ui/Textarea';
import { SpaceDangerZone } from './SpaceDangerZone';
import { settingsGroupFrame, settingsSectionTitle } from '../settingsChrome';
import { t } from '../../../i18n';

const ROOM_TYPE_TEXT = 3;

interface Props {
  spaceId: string;
  space: Space | undefined;
  rooms: SpaceRoom[];
  canManage: boolean;
  /** For the owner-only transfer picker in the danger zone. */
  members: SpaceMember[];
  viewerId: string | undefined;
  onDeleted?: () => void;
  onError: (msg: string) => void;
}

/** Space settings → Overview: icon, name, description, birthday announcements, and the owner's danger zone. */
export const SpaceOverviewPage: Component<Props> = (props) => {
  /**
   * A draft seeded from the server that follows the server's value only while it is untouched.
   * The space object is replaced on every update to any space (an icon upload, saving the other
   * group below, a SPACE_UPDATE from another moderator), so re-seeding on every change wiped
   * whatever was being typed. The memo means only a real change to this field gets here; a
   * draft still equal to the value it was seeded from has not been edited.
   */
  function createServerDraft(server: () => string | undefined) {
    const [draft, setDraft] = createSignal('');
    const value = createMemo(() => server() ?? '');
    createEffect(
      on([() => props.spaceId, value], ([id, v], prev) => {
        if (!prev || prev[0] !== id || draft().trim() === prev[1]) setDraft(v);
      }),
    );
    return [draft, setDraft] as const;
  }

  const [name, setName] = createServerDraft(() => props.space?.name);
  const [description, setDescription] = createServerDraft(() => props.space?.description);
  const [saving, setSaving] = createSignal(false);
  const [iconBusy, setIconBusy] = createSignal(false);
  const [bannerBusy, setBannerBusy] = createSignal(false);
  let fileInput: HTMLInputElement | undefined;
  let bannerInput: HTMLInputElement | undefined;

  // Drafted together with the identity fields above and saved on one button: the greeting
  // template is free text, so saving it on every keystroke would mean a PATCH per character.
  const [birthdayChannelId, setBirthdayChannelId] = createServerDraft(() => props.space?.birthday_channel_id);
  const [birthdayMessage, setBirthdayMessage] = createServerDraft(() => props.space?.birthday_message);
  const [birthdaySaving, setBirthdaySaving] = createSignal(false);

  const textRooms = createMemo(() => props.rooms.filter((r) => r.type === ROOM_TYPE_TEXT));

  const dirty = () =>
    name().trim() !== (props.space?.name ?? '') || description().trim() !== (props.space?.description ?? '');

  const birthdayDirty = () =>
    birthdayChannelId() !== (props.space?.birthday_channel_id ?? '') ||
    birthdayMessage().trim() !== (props.space?.birthday_message ?? '');

  async function save() {
    if (!props.canManage || !dirty()) return;
    const n = name().trim();
    if (!n) return;
    setSaving(true);
    props.onError('');
    try {
      const updated = await patchSpace(props.spaceId, { name: n, description: description().trim() });
      addOrUpdateSpace(updated);
      // What the server kept, so the form is clean again (the drafts no longer equal the value
      // they were seeded from, so createServerDraft leaves them alone).
      setName(updated.name ?? '');
      setDescription(updated.description ?? '');
    } catch (e) {
      props.onError(e instanceof Error ? e.message : t('spaceSettings.saveNameFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function saveBirthdays() {
    if (!props.canManage || !birthdayDirty() || birthdaySaving()) return;
    setBirthdaySaving(true);
    props.onError('');
    try {
      // An empty channel id is how the server is told to stop announcing birthdays.
      const updated = await patchSpace(props.spaceId, {
        birthday_channel_id: birthdayChannelId(),
        birthday_message: birthdayMessage().trim(),
      });
      addOrUpdateSpace(updated);
      setBirthdayChannelId(updated.birthday_channel_id ?? '');
      setBirthdayMessage(updated.birthday_message ?? '');
    } catch (e) {
      props.onError(e instanceof Error ? e.message : t('spaceSettings.overview.birthdaySaveFailed'));
    } finally {
      setBirthdaySaving(false);
    }
  }

  async function onPickIcon(f: File | undefined) {
    if (!f || !props.canManage) return;
    setIconBusy(true);
    props.onError('');
    try {
      addOrUpdateSpace(await uploadSpaceIcon(props.spaceId, f));
    } catch (e) {
      props.onError(e instanceof Error ? e.message : t('spaceSettings.iconUploadFailed'));
    } finally {
      setIconBusy(false);
    }
  }

  async function onPickBanner(f: File | undefined) {
    if (!f || !props.canManage) return;
    setBannerBusy(true);
    props.onError('');
    try {
      addOrUpdateSpace(await uploadSpaceBanner(props.spaceId, f));
    } catch (e) {
      props.onError(e instanceof Error ? e.message : t('spaceSettings.overview.bannerUploadFailed'));
    } finally {
      setBannerBusy(false);
    }
  }

  async function onRemoveBanner() {
    if (!props.canManage) return;
    setBannerBusy(true);
    props.onError('');
    try {
      addOrUpdateSpace(await removeSpaceBanner(props.spaceId));
    } catch (e) {
      props.onError(e instanceof Error ? e.message : t('spaceSettings.overview.bannerRemoveFailed'));
    } finally {
      setBannerBusy(false);
    }
  }

  return (
    <div class="max-w-2xl space-y-8">
      <section class="space-y-3">
        <h3 class={settingsSectionTitle}>{t('spaceSettings.overview.identity')}</h3>
        <div class="flex flex-col gap-5 sm:flex-row sm:items-start">
          <div class="flex shrink-0 flex-col items-center gap-2">
            <div class="size-24 overflow-hidden rounded-3xl border border-border bg-muted/40">
              <Show
                when={props.space?.icon}
                fallback={
                  <div class="flex size-full items-center justify-center bg-primary/25 text-xl font-semibold text-foreground">
                    {(props.space?.name_acronym || props.space?.name || '?').slice(0, 2).toUpperCase()}
                  </div>
                }
              >
                <img src={props.space!.icon} alt="" class="size-full object-cover" />
              </Show>
            </div>
            <input
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              class="hidden"
              ref={(el) => {
                fileInput = el;
              }}
              onChange={(e) => {
                void onPickIcon(e.currentTarget.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
            <Button size="sm" variant="outline" disabled={!props.canManage || iconBusy()} loading={iconBusy()} onClick={() => fileInput?.click()}>
              {t('spaceSettings.uploadIcon')}
            </Button>
          </div>
          <div class="min-w-0 flex-1 space-y-4">
            <Input
              label={t('common.name')}
              value={name()}
              maxLength={100}
              disabled={!props.canManage || saving()}
              onInput={(e) => setName(e.currentTarget.value)}
            />
            <Textarea
              label={t('spaceSettings.description')}
              value={description()}
              rows={4}
              maxLength={1000}
              disabled={!props.canManage || saving()}
              placeholder={t('spaceSettings.overview.descriptionPlaceholder')}
              hint={t('spaceSettings.overview.descriptionHint')}
              onInput={(e) => setDescription(e.currentTarget.value)}
            />
            <Show when={props.canManage}>
              <div class="flex justify-end">
                <Button onClick={() => void save()} disabled={!dirty() || !name().trim() || saving()} loading={saving()}>
                  {t('common.saveChanges')}
                </Button>
              </div>
            </Show>
          </div>
        </div>
      </section>

      <section class="space-y-3">
        <h3 class={settingsSectionTitle}>{t('spaceSettings.overview.banner')}</h3>
        <p class="text-sm text-muted-foreground">{t('spaceSettings.overview.bannerHint')}</p>
        <div class="relative w-full overflow-hidden rounded-2xl border border-border bg-muted/40" style={{ 'aspect-ratio': '16 / 6' }}>
          <Show
            when={props.space?.banner}
            fallback={
              <div class="flex size-full items-center justify-center text-sm text-muted-foreground">
                {t('spaceSettings.overview.noBanner')}
              </div>
            }
          >
            <img src={props.space!.banner} alt="" class="size-full object-cover" />
          </Show>
        </div>
        <input
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp"
          class="hidden"
          ref={(el) => {
            bannerInput = el;
          }}
          onChange={(e) => {
            void onPickBanner(e.currentTarget.files?.[0]);
            e.currentTarget.value = '';
          }}
        />
        <Show when={props.canManage}>
          <div class="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={bannerBusy()} loading={bannerBusy()} onClick={() => bannerInput?.click()}>
              {t('spaceSettings.overview.uploadBanner')}
            </Button>
            <Show when={props.space?.banner}>
              <Button size="sm" variant="ghost" disabled={bannerBusy()} onClick={() => void onRemoveBanner()}>
                {t('common.remove')}
              </Button>
            </Show>
          </div>
        </Show>
      </section>

      <section class="space-y-3">
        <h3 class={settingsSectionTitle}>{t('spaceSettings.overview.birthdaysTitle')}</h3>
        <p class="text-sm text-muted-foreground">{t('spaceSettings.overview.birthdaysHint')}</p>
        <div class={`space-y-4 ${settingsGroupFrame}`}>
          <MenuSelect
            label={t('spaceSettings.overview.birthdayChannel')}
            value={birthdayChannelId()}
            options={[
              { value: '', label: t('spaceSettings.overview.birthdayNoChannel') },
              ...textRooms().map((r) => ({ value: r.id, label: `#${r.name}` })),
            ]}
            disabled={!props.canManage || birthdaySaving()}
            onValueChange={setBirthdayChannelId}
          />
          <Input
            label={t('spaceSettings.overview.birthdayMessage')}
            value={birthdayMessage()}
            maxLength={500}
            placeholder={t('spaceSettings.overview.birthdayMessagePlaceholder')}
            disabled={!props.canManage || birthdaySaving() || !birthdayChannelId()}
            onInput={(e) => setBirthdayMessage(e.currentTarget.value)}
          />
          <p class="text-xs text-muted-foreground">{t('spaceSettings.overview.birthdayMessageHint')}</p>
          <Show when={props.canManage && birthdayDirty()}>
            <div class="flex justify-end">
              <Button
                onClick={() => void saveBirthdays()}
                disabled={birthdaySaving()}
                loading={birthdaySaving()}
              >
                {t('common.saveChanges')}
              </Button>
            </div>
          </Show>
        </div>
      </section>

      <SpaceDangerZone
        spaceId={props.spaceId}
        space={props.space}
        members={props.members}
        viewerId={props.viewerId}
        onDeleted={props.onDeleted}
      />
    </div>
  );
};
