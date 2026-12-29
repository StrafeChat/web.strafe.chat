import { createContext, Show, useContext, type Accessor, type Component, type ParentComponent } from 'solid-js';
import { revealed, revealMedia } from '../stores/ageRestricted';
import { t } from '../i18n';
import { Icon } from './ui/Icon';

/** Marks an age-restricted room or space by its name. */
export const AgeTag: Component<{ class?: string }> = (props) => (
  <span
    class={`app-tag inline-flex h-[15px] shrink-0 select-none items-center justify-center rounded-[4px] bg-muted px-[5px] align-middle text-[9.5px] font-semibold leading-none text-muted-foreground ring-1 ring-inset ring-border ${props.class ?? ''}`}
    title={t('ageRestricted.title')}
    aria-label={t('ageRestricted.title')}
    data-age-tag
  >
    <bdi dir="ltr" aria-hidden="true">18+</bdi>
  </span>
);

/** Whether pictures and videos below are to be covered (stores/ageRestricted coversMedia). */
export const MediaCover = createContext<Accessor<boolean>>(() => false);

/**
 * Around a picture or video in a message: blurred, and out of reach, until the reader asks for it.
 * `id` is what they asked for, so it stays open when its row is drawn again.
 */
export const CoveredMedia: ParentComponent<{
  id: string;
  class?: string;
  /** Too small for words. */
  small?: boolean;
  /** Only blurred: what it is in opens the real thing. */
  still?: boolean;
}> = (props) => {
  const covering = useContext(MediaCover);
  const covered = () => covering() && !revealed[props.id];
  return (
    <Show when={covering()} fallback={props.children}>
      <div class={`relative max-w-full overflow-hidden rounded-lg ${props.class ?? 'w-fit'}`} data-covered={covered() ? '' : undefined}>
        <div class={`h-full ${covered() ? (props.small || props.still ? 'blur-lg' : 'blur-[40px]') : ''}`} inert={covered()}>
          {props.children}
        </div>
        <Show when={covered()}>
          <Show when={!props.still} fallback={<span class="absolute inset-0 bg-black/30" aria-hidden="true" />}>
            <button
              type="button"
              class="group/cover absolute inset-0 flex items-center justify-center bg-black/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              aria-label={t('ageRestricted.showLabel')}
              title={props.small ? t('ageRestricted.showLabel') : undefined}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                revealMedia(props.id);
              }}
            >
              <span class="flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1.5 text-xs font-medium text-white transition-colors group-hover/cover:bg-black/85">
                <Icon class="fa-solid fa-eye text-[11px]" aria-hidden="true" />
                <Show when={!props.small}>{t('ageRestricted.show')}</Show>
              </span>
            </button>
          </Show>
        </Show>
      </div>
    </Show>
  );
};
