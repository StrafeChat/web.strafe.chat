import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import { COMMAND_TYPE, getCommandSettings, putCommandSettings, type BotCommand, type CommandRule, type CommandSettings } from '../../../api/commands';
import type { SpaceMember, SpaceRole, SpaceRoom } from '../../../api/spaces';
import { t } from '../../../i18n';
import { hasPerm } from '../../../lib/permBits';
import { customRolesHighestFirst } from '../../../lib/roleOrder';
import { SPACE_ROLE_PERM_ROWS, spaceRoleColorHex } from '../../../lib/spacePermissions';
import { commandErrorText } from '../../../stores/botCommands';
import { isRemoteUser } from '../../../stores/instance';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { MenuSelect } from '../../ui/MenuSelect';
import { Toggle } from '../../ui/Toggle';
import { UserCell } from '../../ui/UserCell';
import { settingsGroupFrame, settingsRowShell, settingsSectionTitle } from '../settingsChrome';

interface Props {
  spaceId: string;
  members: SpaceMember[];
  roles: SpaceRole[];
  rooms: SpaceRoom[];
  onError: (msg: string) => void;
}

const EVERY: CommandRule = { enabled: true, role_ids: [], room_mode: '', room_ids: [] };
const limits = (r: CommandRule | undefined) => !!r && (!r.enabled || r.role_ids.length > 0 || r.room_mode !== '');

const TYPE_ICON: Record<number, string> = {
  [COMMAND_TYPE.slash]: 'fa-keyboard',
  [COMMAND_TYPE.user]: 'fa-user',
  [COMMAND_TYPE.message]: 'fa-message',
};

const Chip: Component<{ label: string; color?: string; onRemove: () => void }> = (props) => (
  <span class="flex max-w-full items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 py-1 pe-1 ps-2 text-xs text-foreground">
    <Show when={props.color}>
      <span class="size-2 shrink-0 rounded-full" style={{ 'background-color': props.color }} />
    </Show>
    <span class="truncate" dir="auto">{props.label}</span>
    <button
      type="button"
      class="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
      aria-label={t('spaceSettings.bots.remove', { name: props.label })}
      onClick={() => props.onRemove()}
    >
      <Icon class="fa-solid fa-xmark text-[10px]" aria-hidden="true" />
    </button>
  </span>
);

/** Who may use something, and in which rooms. */
const RuleEditor: Component<{
  rule: CommandRule;
  roles: SpaceRole[];
  rooms: SpaceRoom[];
  /** What applies while no role is chosen. */
  everyone: string;
  onChange: (patch: Partial<CommandRule>) => void;
}> = (props) => {
  const roomName = (r: SpaceRoom) => (r.type === 3 ? `#${r.name}` : r.name || '');
  return (
    <div class="space-y-4">
      <div class="space-y-2">
        <p class="text-sm font-medium text-foreground">{t('spaceSettings.bots.who')}</p>
        <Show when={props.rule.role_ids.length} fallback={<p class="text-sm text-muted-foreground">{props.everyone}</p>}>
          <div class="flex flex-wrap gap-1.5">
            <For each={props.rule.role_ids}>
              {(id) => {
                const role = () => props.roles.find((r) => r.id === id);
                return (
                  <Chip
                    label={role()?.name ?? id}
                    color={spaceRoleColorHex(role()?.color ?? 0)}
                    onRemove={() => props.onChange({ role_ids: props.rule.role_ids.filter((x) => x !== id) })}
                  />
                );
              }}
            </For>
          </div>
        </Show>
        <MenuSelect
          ariaLabel={t('spaceSettings.bots.addRole')}
          value=""
          options={[
            { value: '', label: t('spaceSettings.bots.addRole') },
            ...props.roles.filter((r) => !props.rule.role_ids.includes(r.id)).map((r) => ({ value: r.id, label: r.name })),
          ]}
          onValueChange={(id) => id && props.onChange({ role_ids: [...props.rule.role_ids, id] })}
        />
      </div>
      <div class="space-y-2">
        <MenuSelect
          label={t('spaceSettings.bots.where')}
          value={props.rule.room_mode}
          options={[
            { value: '', label: t('spaceSettings.bots.everyRoom') },
            { value: 'except', label: t('spaceSettings.bots.exceptRooms') },
            { value: 'only', label: t('spaceSettings.bots.onlyRooms') },
          ]}
          onValueChange={(mode) => props.onChange({ room_mode: mode as CommandRule['room_mode'], ...(mode ? {} : { room_ids: [] }) })}
        />
        <Show when={props.rule.room_mode}>
          <div class="flex flex-wrap gap-1.5">
            <For each={props.rule.room_ids} fallback={<p class="text-xs text-muted-foreground">{t('spaceSettings.bots.noRooms')}</p>}>
              {(id) => {
                const room = () => props.rooms.find((r) => r.id === id);
                return <Chip label={room() ? roomName(room()!) : id} onRemove={() => props.onChange({ room_ids: props.rule.room_ids.filter((x) => x !== id) })} />;
              }}
            </For>
          </div>
          <MenuSelect
            ariaLabel={t('spaceSettings.bots.addRoom')}
            value=""
            options={[
              { value: '', label: t('spaceSettings.bots.addRoom') },
              ...props.rooms.filter((r) => !props.rule.room_ids.includes(r.id)).map((r) => ({ value: r.id, label: roomName(r) })),
            ]}
            onValueChange={(id) => id && props.onChange({ room_ids: [...props.rule.room_ids, id] })}
          />
        </Show>
      </div>
    </div>
  );
};

/** Who may use one bot's commands, for all of them and one by one. Saved together. */
const BotCommandSettings: Component<Props & { bot: SpaceMember }> = (props) => {
  const [commands, setCommands] = createSignal<BotCommand[] | null>(null);
  const [draft, setDraft] = createStore<CommandSettings>({ ...EVERY, commands: {} });
  const [saved, setSaved] = createSignal('');
  const [open, setOpen] = createSignal('');
  const [busy, setBusy] = createSignal(false);

  const roles = createMemo(() => {
    const everyone = props.roles.filter((r) => r.name === '@everyone');
    return [...customRolesHighestFirst(props.roles, everyone[0]?.id), ...everyone];
  });
  const rooms = createMemo(() => props.rooms.filter((r) => r.type === 3 || r.type === 4 || r.type === 7));

  /** As sent: a command's rule that limits nothing is left out. */
  const settings = (): CommandSettings => ({
    ...unwrap(draft),
    commands: Object.fromEntries(Object.entries(draft.commands).filter(([, r]) => limits(r))),
  });
  const shape = (s: CommandSettings) => {
    const rule = (r: CommandRule) => [r.enabled, [...r.role_ids].sort(), r.room_mode, [...r.room_ids].sort()];
    return JSON.stringify([rule(s), Object.entries(s.commands).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, r]) => [id, rule(r)])]);
  };
  const dirty = () => commands() !== null && shape(settings()) !== saved();

  async function load(live: () => boolean = () => true) {
    try {
      const got = await getCommandSettings(props.spaceId, props.bot.id);
      if (!live()) return;
      setDraft(reconcile(got.settings));
      setSaved(shape(settings()));
      setCommands(got.commands);
    } catch (e) {
      if (!live()) return;
      props.onError(commandErrorText(e));
      setCommands((c) => c ?? []);
    }
  }
  createEffect(
    on(
      () => props.bot.id,
      () => {
        let live = true;
        onCleanup(() => (live = false));
        void load(() => live);
      }
    )
  );

  async function save() {
    setBusy(true);
    props.onError('');
    try {
      await putCommandSettings(props.spaceId, props.bot.id, settings());
      await load();
    } catch (e) {
      props.onError(commandErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  const needs = (c: BotCommand) => {
    if (c.default_member_permissions == null) return t('spaceSettings.bots.everyone');
    const bits = c.default_member_permissions;
    const names = SPACE_ROLE_PERM_ROWS.filter((r) => hasPerm(bits, r.bit)).map((r) => r.label);
    return names.length ? t('spaceSettings.bots.needs', { permissions: names.join(', ') }) : t('spaceSettings.bots.adminsOnly');
  };

  return (
    <Show when={commands()} fallback={<p class="text-sm text-muted-foreground">{t('common.loading')}</p>}>
      {(list) => (
        <div class="space-y-6" data-bot-command-settings>
          <section class="space-y-3">
            <h3 class={settingsSectionTitle}>{t('spaceSettings.bots.allTitle')}</h3>
            <div class={`${settingsGroupFrame} space-y-4`}>
              <div class="flex items-center justify-between gap-4">
                <div>
                  <p class="text-sm font-semibold text-foreground">{t('spaceSettings.bots.allow')}</p>
                  <p class="mt-0.5 text-xs text-muted-foreground">{t('spaceSettings.bots.allowHint')}</p>
                </div>
                <Toggle checked={draft.enabled} label={t('spaceSettings.bots.allow')} onChange={(enabled) => setDraft('enabled', enabled)} />
              </div>
              <Show when={draft.enabled}>
                <RuleEditor
                  rule={draft}
                  roles={roles()}
                  rooms={rooms()}
                  everyone={t('spaceSettings.bots.everyone')}
                  onChange={(patch) => setDraft(patch)}
                />
              </Show>
            </div>
          </section>

          <section class="space-y-3">
            <h3 class={settingsSectionTitle}>{t('spaceSettings.bots.commandsTitle')}</h3>
            <p class="text-xs text-muted-foreground">{t('spaceSettings.bots.commandsHint')}</p>
            <div class="space-y-1.5">
              <For each={list()} fallback={<p class="text-sm text-muted-foreground">{t('spaceSettings.bots.noCommands')}</p>}>
                {(c) => {
                  const rule = () => draft.commands[c.id] ?? EVERY;
                  const change = (patch: Partial<CommandRule>) => setDraft('commands', c.id, { ...EVERY, ...unwrap(rule()), ...patch });
                  return (
                    <div class="overflow-hidden rounded-xl border border-border/70 bg-muted/20" data-command={c.name}>
                      <div class="flex items-center gap-3 px-4 py-3">
                        <button
                          type="button"
                          class="flex min-w-0 flex-1 items-center gap-3 rounded text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          aria-expanded={open() === c.id}
                          onClick={() => setOpen((id) => (id === c.id ? '' : c.id))}
                        >
                          <Icon class={`fa-solid ${TYPE_ICON[c.type] ?? 'fa-keyboard'} shrink-0 text-sm text-muted-foreground`} aria-hidden="true" />
                          <span class="min-w-0 flex-1">
                            <span class="block truncate text-sm font-semibold text-foreground"><bdi>{c.type === COMMAND_TYPE.slash ? `/${c.name}` : c.name}</bdi></span>
                            <span class="block truncate text-xs text-muted-foreground">
                              <bdi>{c.type === COMMAND_TYPE.slash ? c.description : t(c.type === COMMAND_TYPE.user ? 'spaceSettings.bots.userMenu' : 'spaceSettings.bots.messageMenu')}</bdi>
                            </span>
                          </span>
                          <Show when={rule().enabled && limits(draft.commands[c.id])}>
                            <span class="shrink-0 rounded-md bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">{t('spaceSettings.bots.changed')}</span>
                          </Show>
                          <Icon class={`fa-solid ${open() === c.id ? 'fa-chevron-up' : 'fa-chevron-down'} shrink-0 text-xs text-muted-foreground`} aria-hidden="true" />
                        </button>
                        <Toggle checked={rule().enabled} label={t('spaceSettings.bots.allowOne', { name: c.name })} onChange={(enabled) => change({ enabled })} />
                      </div>
                      <Show when={open() === c.id}>
                        <div class="border-t border-border/60 px-4 py-4">
                          <RuleEditor rule={rule()} roles={roles()} rooms={rooms()} everyone={needs(c)} onChange={change} />
                        </div>
                      </Show>
                    </div>
                  );
                }}
              </For>
            </div>
          </section>

          <Show when={dirty()}>
            <div class="sticky bottom-0 flex items-center justify-end gap-2 rounded-xl border border-border bg-popover/95 p-3 shadow-lg backdrop-blur">
              <span class="me-auto text-sm text-muted-foreground">{t('spaceSettings.bots.unsaved')}</span>
              <Button size="sm" variant="ghost" disabled={busy()} onClick={() => void load()}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" loading={busy()} onClick={() => void save()}>
                {t('common.save')}
              </Button>
            </div>
          </Show>
        </div>
      )}
    </Show>
  );
};

/** Space settings → Bots: the bots here, and who may use their commands where. */
export const SpaceBotsPage: Component<Props> = (props) => {
  const bots = createMemo(() => props.members.filter((m) => m.bot).sort((a, b) => (a.display_name || a.username).localeCompare(b.display_name || b.username)));
  const [selected, setSelected] = createSignal('');
  const bot = () => bots().find((b) => b.id === selected());
  const cell = (b: SpaceMember) => (
    <UserCell
      name={b.display_name || b.username}
      bot
      username={b.username}
      avatar={b.avatar}
      user={b}
      subline={isRemoteUser(b) ? t('commands.runsOn', { domain: b.home_domain! }) : undefined}
    />
  );
  return (
    <div class="max-w-2xl space-y-4">
      <Show
        when={bot()}
        keyed
        fallback={
          <div class="space-y-1.5">
            <For each={bots()} fallback={<EmptyState icon="fa-solid fa-robot" body={t('spaceSettings.bots.none')} />}>
              {(b) => (
                <button type="button" class={`${settingsRowShell} w-full justify-between text-start`} data-bot={b.id} onClick={() => setSelected(b.id)}>
                  {cell(b)}
                  <Icon class="fa-solid fa-chevron-right shrink-0 text-xs text-muted-foreground rtl:-scale-x-100" aria-hidden="true" />
                </button>
              )}
            </For>
          </div>
        }
      >
        {(b) => (
          <>
            <div class="flex items-center gap-3">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  props.onError('');
                  setSelected('');
                }}
              >
                <Icon class="fa-solid fa-arrow-left text-xs rtl:-scale-x-100" aria-hidden="true" />
                {t('common.back')}
              </Button>
              {cell(b)}
            </div>
            <BotCommandSettings {...props} bot={b} />
          </>
        )}
      </Show>
    </div>
  );
};
