import { Icon } from './ui/Icon';
import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import { profileDomain } from '../stores/instance';
import { spaces } from '../stores/spaces';
import { formatLongDate } from '../lib/utils/datetime';
import { appSectionLabel } from '../theme/appChrome';
import { t } from '../i18n';

/** Snowflake ids count milliseconds from this epoch (bwmarrin/snowflake's default, equinox/internal/id). */
const ID_EPOCH_MS = 1288834974657;

/** When an account was created, read from its id (on its home instance: `originId` for
 * someone from another instance). Null for anything that is not an id. */
export function accountCreatedAt(id: string | undefined): Date | null {
  if (!id || !/^\d{1,20}$/.test(id)) return null;
  try {
    const ms = Number(BigInt(id) >> 22n) + ID_EPOCH_MS;
    return ms > ID_EPOCH_MS && ms < Date.now() + 86_400_000 ? new Date(ms) : null;
  } catch {
    return null;
  }
}

/**
 * Discord's "Member since": when they joined Strafe (their home instance, named by its domain
 * when it is another one, or this one federates), and when they joined the space being looked
 * at, if any.
 */
export const ProfileMemberSince: Component<{
  userId?: string;
  /** Their id on their home instance, for someone from elsewhere. */
  originId?: string;
  homeDomain?: string;
  /** Already formatted: when they joined the space in view. */
  joinedSpaceLabel?: string;
  /** The space in view, pictured beside that date. */
  spaceId?: string;
  class?: string;
}> = (props) => {
  const created = () => accountCreatedAt(props.originId || props.userId);
  const where = () => profileDomain(props.homeDomain) || 'Strafe';
  const space = () => (props.spaceId ? spaces.spaces.find((x) => x.id === props.spaceId) : undefined);
  return (
    <Show when={created() || props.joinedSpaceLabel}>
      <div class={props.class} data-profile-member-since>
        <p class={`mb-1.5 ${appSectionLabel}`}>{t('profile.memberSince')}</p>
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-foreground/90">
          <Show when={created()}>
            {(d) => (
              <span class="inline-flex items-center gap-1.5" data-tooltip={t('profile.joinedInstance', { instance: where() })}>
                <img src="/icons/strafe-mark.png" alt="" class="size-3.5 object-contain" draggable={false} aria-hidden="true" />
                <span class="sr-only">{t('profile.joinedInstance', { instance: where() })}</span>
                {formatLongDate(d().toISOString())}
              </span>
            )}
          </Show>
          <Show when={props.joinedSpaceLabel}>
            <span
              class="inline-flex items-center gap-1.5"
              data-tooltip={space() ? t('profile.joinedInstance', { instance: space()!.name }) : t('profile.joinedSpace')}
            >
              <Show
                when={space()}
                fallback={<Icon class="fa-solid fa-layer-group text-xs text-muted-foreground" aria-hidden="true" />}
              >
                {(sp) => (
                  <span
                    class="flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-[5px] bg-muted text-[7px] font-bold leading-none text-foreground"
                    aria-hidden="true"
                  >
                    <Show when={sp().icon} fallback={(sp().name_acronym || sp().name.slice(0, 2)).slice(0, 3)}>
                      <img src={sp().icon} alt="" class="size-full object-cover" draggable={false} />
                    </Show>
                  </span>
                )}
              </Show>
              <span class="sr-only">{space() ? t('profile.joinedInstance', { instance: space()!.name }) : t('profile.joinedSpace')}</span>
              {props.joinedSpaceLabel}
            </span>
          </Show>
        </div>
      </div>
    </Show>
  );
};
