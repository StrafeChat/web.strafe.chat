import { Icon } from './ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createSignal, onCleanup } from 'solid-js';
import { discordTemplateCode, previewDiscordTemplate, type DiscordTemplatePreview, type SpaceRoom } from '../api/spaces';
import { isApiError } from '../api/ApiError';
import { roomTypeIcon } from './layout/spaceRooms/RoomTypeIcon';
import { Input } from './ui/Input';
import { AgeTag } from './AgeRestricted';
import { t } from '../i18n';

const ROOM_TYPE_SECTION = 5;
const MAX_ROLE_CHIPS = 12;

interface DiscordTemplatePickerProps {
  disabled?: boolean;
  /** The preview that will be used, or null while there is none. */
  onChange: (preview: DiscordTemplatePreview | null) => void;
}

function errorText(err: unknown): string {
  if (isApiError(err)) {
    if (err.code === 'template_not_found') return t('createSpace.template.notFound');
    if (err.code === 'template_invalid') return t('createSpace.template.invalid');
    if (err.code === 'templates_off') return t('createSpace.template.off');
    if (err.status === 429) return t('createSpace.template.tooMany');
  }
  return t('createSpace.template.unavailable');
}

function colorHex(c: number): string {
  return `#${(c & 0xffffff).toString(16).padStart(6, '0')}`;
}

/**
 * "Start from a Discord template": paste a discord.new link, see what the space will hold.
 * The instance fetches the template; the browser never talks to Discord.
 */
export const DiscordTemplatePicker: Component<DiscordTemplatePickerProps> = (props) => {
  const [input, setInput] = createSignal('');
  const [preview, setPreview] = createSignal<DiscordTemplatePreview | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The code the newest lookup is for: an older answer arriving late is dropped.
  let latest = '';
  onCleanup(() => clearTimeout(timer));

  function set(p: DiscordTemplatePreview | null) {
    setPreview(p);
    props.onChange(p);
  }

  async function load(code: string) {
    latest = code;
    setLoading(true);
    setError('');
    try {
      const p = await previewDiscordTemplate(code);
      if (latest !== code) return;
      set(p);
    } catch (err) {
      if (latest !== code) return;
      set(null);
      setError(errorText(err));
    } finally {
      if (latest === code) setLoading(false);
    }
  }

  function onInput(value: string) {
    setInput(value);
    clearTimeout(timer);
    setError('');
    const code = discordTemplateCode(value);
    if (!code) {
      latest = '';
      setLoading(false);
      if (preview()) set(null);
      if (value.trim().length > 8) setError(t('createSpace.template.invalid'));
      return;
    }
    if (preview()?.code === code) return;
    if (preview()) set(null);
    timer = setTimeout(() => void load(code), 350);
  }

  return (
    <div class="flex flex-col gap-3" data-discord-template>
      <Input
        id="create-space-template"
        label={t('createSpace.template.label')}
        type="text"
        value={input()}
        onInput={(e) => onInput(e.currentTarget.value)}
        placeholder="discord.new/…"
        disabled={props.disabled}
        error={error() || undefined}
        autocomplete="off"
        spellcheck={false}
      />
      <Show when={loading()}>
        <div class="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          <Icon class="fa-solid fa-spinner fa-spin" aria-hidden="true" />
          {t('createSpace.template.loading')}
        </div>
      </Show>
      <Show when={preview()} keyed>
        {(p) => (
          <div class="overflow-hidden rounded-lg border border-border bg-muted/30" data-discord-template-preview>
            <div class="flex items-start gap-3 border-b border-border px-3 py-2.5">
              <Icon class="fa-brands fa-discord mt-0.5 text-base text-muted-foreground" aria-hidden="true" />
              <div class="min-w-0 flex-1">
                <div class="truncate text-sm font-semibold text-foreground">{p.name}</div>
                <div class="text-xs text-muted-foreground">
                  {t('createSpace.template.rooms', { count: p.rooms.filter((r) => r.type !== ROOM_TYPE_SECTION).length })}
                  {' · '}
                  {t('createSpace.template.roles', { count: p.roles.length })}
                </div>
              </div>
            </div>
            <ul class="max-h-52 overflow-y-auto px-2 py-2 text-sm" aria-label={t('createSpace.template.roomsLabel')}>
              <For each={p.rooms}>
                {(room) => (
                  <Show
                    when={room.type !== ROOM_TYPE_SECTION}
                    fallback={
                      <li class="flex items-center gap-1 px-1 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground first:pt-0">
                        <span class="truncate">{room.name}</span>
                        <Show when={room.private}>
                          <Icon class="fa-solid fa-lock text-[9px]" title={t('room.privateBadge')} aria-hidden="true" />
                        </Show>
                      </li>
                    }
                  >
                    <li class={`flex items-center gap-2 rounded px-1 py-0.5 ${room.parent != null ? 'ps-3' : ''}`}>
                      {roomTypeIcon({ type: room.type, announcement: room.announcement, stage: room.stage } as SpaceRoom, {
                        private: room.private === true,
                      })}
                      <span class="truncate text-foreground/90">{room.name}</span>
                      <Show when={room.age_restricted}>
                        <AgeTag />
                      </Show>
                    </li>
                  </Show>
                )}
              </For>
            </ul>
            <Show when={p.roles.length > 0}>
              <div
                class="flex flex-wrap gap-1.5 border-t border-border px-3 py-2.5"
                aria-label={t('createSpace.template.rolesLabel')}
              >
                <For each={p.roles.slice(0, MAX_ROLE_CHIPS)}>
                  {(role) => (
                    <span class="inline-flex max-w-40 items-center gap-1.5 rounded-full border border-border bg-background/60 px-2 py-0.5 text-xs text-foreground">
                      <span
                        class={`size-2.5 shrink-0 rounded-full ${role.color ? '' : 'bg-muted-foreground'}`}
                        style={role.color ? { 'background-color': colorHex(role.color) } : undefined}
                        aria-hidden="true"
                      />
                      <span class="truncate">{role.name}</span>
                    </span>
                  )}
                </For>
                <Show when={p.roles.length > MAX_ROLE_CHIPS}>
                  <span class="px-1 py-0.5 text-xs text-muted-foreground">
                    {t('createSpace.template.moreRoles', { count: p.roles.length - MAX_ROLE_CHIPS })}
                  </span>
                </Show>
              </div>
            </Show>
            <div class="flex flex-col gap-1 border-t border-border px-3 py-2.5 text-xs text-muted-foreground">
              <p>{t('createSpace.template.note')}</p>
              <Show when={p.skipped > 0}>
                <p>{t('createSpace.template.skipped', { count: p.skipped })}</p>
              </Show>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
};
