import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import { t } from '../../../i18n';
import { spaceRoleColorHex } from '../../../lib/spacePermissions';
import type { SpaceRole, SpaceRoom } from '../../../api/spaces';
import { Icon } from '../../ui/Icon';
import { MenuSelect } from '../../ui/MenuSelect';

export interface ChipOption {
  id: string;
  label: string;
  color?: string;
}

export const roleChips = (roles: SpaceRole[]): ChipOption[] => roles.map((r) => ({ id: r.id, label: r.name, color: spaceRoleColorHex(r.color ?? 0) }));
export const roomChips = (rooms: SpaceRoom[]): ChipOption[] => rooms.map((r) => ({ id: r.id, label: r.type === 3 ? `#${r.name}` : r.name || '' }));

/** The rooms messages are written in: text and voice rooms, and forums. */
export const writableRooms = (rooms: SpaceRoom[]) => rooms.filter((r) => r.type === 3 || r.type === 4 || r.type === 7);

const Chip: Component<{ option: ChipOption; onRemove: () => void }> = (props) => (
  <span class="flex max-w-full items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 py-1 pe-1 ps-2 text-xs text-foreground">
    <Show when={props.option.color}>
      <span class="size-2 shrink-0 rounded-full" style={{ 'background-color': props.option.color }} />
    </Show>
    <span class="truncate" dir="auto">{props.option.label}</span>
    <button
      type="button"
      class="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
      aria-label={t('spaceSettings.bots.remove', { name: props.option.label })}
      onClick={() => props.onRemove()}
    >
      <Icon class="fa-solid fa-xmark text-[10px]" aria-hidden="true" />
    </button>
  </span>
);

/** Roles or rooms chosen from the space's, as chips over a menu of the rest. */
export const ChipPicker: Component<{
  options: ChipOption[];
  chosen: string[];
  addLabel: string;
  /** Said while none is chosen. */
  empty?: string;
  onChange: (ids: string[]) => void;
}> = (props) => (
  <div class="space-y-2">
    <Show when={props.chosen.length || props.empty}>
      <div class="flex flex-wrap gap-1.5">
        <For each={props.chosen} fallback={<p class="text-xs text-muted-foreground">{props.empty}</p>}>
          {(id) => <Chip option={props.options.find((o) => o.id === id) ?? { id, label: id }} onRemove={() => props.onChange(props.chosen.filter((x) => x !== id))} />}
        </For>
      </div>
    </Show>
    <MenuSelect
      ariaLabel={props.addLabel}
      value=""
      options={[{ value: '', label: props.addLabel }, ...props.options.filter((o) => !props.chosen.includes(o.id)).map((o) => ({ value: o.id, label: o.label }))]}
      onValueChange={(id) => id && props.onChange([...props.chosen, id])}
    />
  </div>
);
