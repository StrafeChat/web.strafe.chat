import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import type { SpaceRoom } from '../../api/spaces';
import { getDomainFromUrl } from '../../stores/externalLink';
import { openLinkRoom } from '../../lib/linkRooms';
import { Button } from '../ui/Button';
import { t } from '../../i18n';

/**
 * A link room opened by its own address (a shared room link, a bookmark): it has no page of
 * its own, so this says where it goes and offers to go there. Clicking it in the room list
 * opens the URL straight away instead.
 */
export const LinkRoomView: Component<{ room: SpaceRoom }> = (props) => (
  <div class="flex min-h-0 flex-1 items-center justify-center p-6" data-link-room={props.room.id}>
    <div class="flex max-w-md flex-col items-center gap-3 text-center">
      <span class="flex size-12 items-center justify-center rounded-full bg-muted/50 text-muted-foreground">
        <Icon class="fa-solid fa-arrow-up-right-from-square text-lg" aria-hidden="true" />
      </span>
      <h2 class="text-lg font-semibold text-foreground">{props.room.name}</h2>
      <Show when={props.room.link_url} fallback={<p class="text-sm text-muted-foreground">{t('linkRoom.noUrl')}</p>}>
        <p class="text-sm text-muted-foreground">{t('linkRoom.goesTo', { domain: getDomainFromUrl(props.room.link_url!) })}</p>
        <p class="max-w-full break-all rounded-md bg-muted/40 px-2 py-1 font-mono text-xs text-muted-foreground">{props.room.link_url}</p>
        <Button type="button" onClick={() => openLinkRoom(props.room)}>
          {t('linkRoom.open')}
        </Button>
      </Show>
    </div>
  </div>
);
