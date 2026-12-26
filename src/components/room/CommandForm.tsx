import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';
import { OPTION_TYPE, type CommandChoice, type CommandOption, type GivenOption } from '../../api/commands';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole, SpaceRoom } from '../../api/spaces';
import { t } from '../../i18n';
import { pickPeople, pickRoles, pickRooms, type Pickable } from '../../lib/pickables';
import { askChoices, commandErrorText, useSlashCommand as sendCommand, type SlashEntry } from '../../stores/botCommands';
import { isRemoteUser } from '../../stores/instance';
import { appComposerStrip, appMenuItem, appMenuPanel } from '../../theme/appChrome';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { PickableMark } from '../messageList/PickableMark';
import { Icon } from '../ui/Icon';
import { IconButton } from '../ui/IconButton';

interface Props {
  entry: SlashEntry;
  roomId: string;
  /** The room is end-to-end encrypted; what is filled in here is not. */
  encrypted: boolean;
  participants?: RoomParticipant[];
  spaceRoles?: SpaceRole[];
  spaceRooms?: SpaceRoom[];
  /** Leaves the command; `sent` once it is on its way. */
  onClose: (sent: boolean) => void;
}

/** What an option holds: the text shown, and the value picked for it. */
interface Field {
  text: string;
  picked?: string | number | boolean;
}

type Suggestion = Pickable<string | number | boolean>;

const T = OPTION_TYPE;
const MAX_SUGGESTIONS = 25;

const mustPick = (o: CommandOption) => !!o.choices?.length || (o.type >= T.boolean && o.type <= T.mentionable);

/** An argument's value as the bot gets it, or what is wrong with it. */
function read(o: CommandOption, f: Field | undefined): { value?: string | number | boolean; error?: string } {
  if (f?.picked !== undefined) return { value: f.picked };
  const text = f?.text ?? '';
  if (!text.trim()) return o.required ? { error: t('commands.form.required') } : {};
  if (mustPick(o)) {
    const c = o.choices?.find((x) => x.name.toLowerCase() === text.trim().toLowerCase());
    return c ? { value: c.value } : { error: t('commands.form.pick') };
  }
  if (o.type === T.text) {
    const n = [...text].length;
    if (o.min_length != null && n < o.min_length) return { error: t('commands.form.minLength', { count: o.min_length }) };
    if (o.max_length != null && n > o.max_length) return { error: t('commands.form.maxLength', { count: o.max_length }) };
    return { value: text };
  }
  const n = Number(text.trim());
  if (!Number.isFinite(n) || (o.type === T.integer && !Number.isSafeInteger(n))) {
    return { error: t(o.type === T.integer ? 'commands.form.integer' : 'commands.form.number') };
  }
  if (o.min_value != null && n < o.min_value) return { error: t('commands.form.min', { value: String(o.min_value) }) };
  if (o.max_value != null && n > o.max_value) return { error: t('commands.form.max', { value: String(o.max_value) }) };
  return { value: n };
}

/** The composer while a slash command is being filled in: one field for each argument. */
export const CommandForm: Component<Props> = (props) => {
  const options = () => props.entry.options;
  const [fields, setFields] = createStore<Record<string, Field>>({});
  const [added, setAdded] = createSignal<string[]>([]);
  const [focused, setFocused] = createSignal('');
  const [index, setIndex] = createSignal(0);
  /** The arrows moved through the list, so Enter means the row and not "send". */
  const [moved, setMoved] = createSignal(false);
  const [error, setError] = createSignal('');
  const [checked, setChecked] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [completions, setCompletions] = createSignal<CommandChoice[]>([]);
  const [completing, setCompleting] = createSignal(false);
  const inputs = new Map<string, HTMLInputElement>();
  let submitEl: HTMLButtonElement | undefined;

  const shown = createMemo(() => options().filter((o) => o.required || added().includes(o.name)));
  const hidden = createMemo(() => options().filter((o) => !o.required && !added().includes(o.name)));
  const current = () => shown().find((o) => o.name === focused());

  const focus = (name?: string) => queueMicrotask(() => ((name && inputs.get(name)) || submitEl)?.focus());
  onMount(() => focus(shown()[0]?.name));

  const given = (focusedName?: string): GivenOption[] =>
    shown().flatMap((o): GivenOption[] => {
      if (o.name === focusedName) return [{ name: o.name, value: fields[o.name]?.text ?? '', focused: true }];
      const { value } = read(o, fields[o.name]);
      return value === undefined ? [] : [{ name: o.name, value }];
    });

  // Autocomplete: ask once typing pauses, and drop an answer that a later one overtook.
  createEffect(
    on([() => current()?.autocomplete && current()!.name, () => fields[focused()]?.text ?? ''], ([name]) => {
      setCompletions([]);
      setCompleting(!!name);
      if (!name || fields[name]?.picked !== undefined) return setCompleting(false);
      let live = true;
      const timer = setTimeout(() => {
        void askChoices(props.roomId, props.entry, untrack(() => given(name))).then((list) => {
          if (!live) return;
          setCompletions(list);
          setCompleting(false);
        });
      }, 250);
      onCleanup(() => {
        live = false;
        clearTimeout(timer);
      });
    })
  );

  const suggestions = createMemo((): Suggestion[] => {
    const o = current();
    const f = o && fields[o.name];
    if (!o || f?.picked !== undefined) return [];
    const q = (f?.text ?? '').trim().toLowerCase();
    let list: Suggestion[] = [];
    if (o.choices?.length) list = o.choices.filter((c) => c.name.toLowerCase().includes(q)).map((c) => ({ label: c.name, value: c.value }));
    else if (o.autocomplete) list = completions().map((c) => ({ label: c.name, value: c.value }));
    else if (o.type === T.boolean) {
      list = [
        { label: t('commands.form.yes'), value: true },
        { label: t('commands.form.no'), value: false },
      ].filter((c) => c.label.toLowerCase().includes(q));
    } else if (o.type === T.user) list = pickPeople(props.participants, q);
    else if (o.type === T.role) list = pickRoles(props.spaceRoles, q);
    else if (o.type === T.mentionable) list = [...pickPeople(props.participants, q).slice(0, MAX_SUGGESTIONS - 5), ...pickRoles(props.spaceRoles, q)];
    else if (o.type === T.room) list = pickRooms(props.spaceRooms, q, o.room_types);
    return list.slice(0, MAX_SUGGESTIONS);
  });
  const selected = () => Math.min(index(), suggestions().length - 1);
  createEffect(
    on([focused, suggestions], () => {
      setIndex(0);
      setMoved(false);
    })
  );

  const errorOf = (o: CommandOption) => read(o, fields[o.name]).error;
  /** Whether what is said is a mistake to put right. */
  const told = () => {
    const o = current();
    return !!error() || (!!o && checked() && !!errorOf(o) && !suggestions().length);
  };
  /** What is said about the option in hand: what is wrong once that was looked at, else what it is. */
  const hint = () => {
    const o = current();
    if (!o) return '';
    const wrong = errorOf(o);
    return wrong && (checked() || (fields[o.name]?.text ?? '') !== '') && !suggestions().length ? wrong : o.description;
  };

  function type(o: CommandOption, text: string) {
    setError('');
    setFields(o.name, { text, picked: undefined });
  }

  function pick(o: CommandOption, s: Suggestion) {
    setError('');
    setFields(o.name, { text: s.label, picked: s.value });
    const next = shown().find((x) => x.required && x.name !== o.name && errorOf(x));
    focus(next?.name ?? o.name);
  }

  function add(name: string) {
    setAdded((prev) => [...prev, name]);
    focus(name);
  }

  function remove(o: CommandOption) {
    const list = shown();
    const before = list[list.findIndex((x) => x.name === o.name) - 1];
    setAdded((prev) => prev.filter((n) => n !== o.name));
    setFields(o.name, { text: '', picked: undefined });
    focus(before?.name);
  }

  async function submit() {
    if (busy()) return;
    setChecked(true);
    const bad = shown().find(errorOf);
    if (bad) return focus(bad.name);
    setBusy(true);
    setError('');
    try {
      await sendCommand(props.roomId, props.entry, given());
      props.onClose(true);
    } catch (err) {
      setError(commandErrorText(err));
      setBusy(false);
      focus(focused() || shown()[0]?.name);
    }
  }

  function onKeyDown(e: KeyboardEvent, o: CommandOption) {
    if (e.isComposing || e.keyCode === 229) return;
    const list = suggestions();
    const empty = !(fields[o.name]?.text ?? '');
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && list.length) {
      e.preventDefault();
      setMoved(true);
      setIndex((selected() + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length);
    } else if ((e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) && list.length && (!empty || moved() || (o.required && e.key === 'Enter'))) {
      e.preventDefault();
      pick(o, list[selected()]!);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void submit();
    } else if (e.key === 'Backspace' && empty) {
      e.preventDefault();
      if (!o.required) remove(o);
      else if (shown()[0]?.name === o.name) props.onClose(false);
    }
  }

  return (
    <div
      data-command-form
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        props.onClose(false);
      }}
    >
      <Show when={suggestions().length > 0}>
        <div class={`absolute bottom-full left-0 right-0 mb-2 max-h-60 overflow-y-auto ${appMenuPanel}`} role="listbox" aria-label={t('composer.completionAria')}>
          <For each={suggestions()}>
            {(s, i) => (
              <button
                type="button"
                role="option"
                aria-selected={i() === selected()}
                ref={(el) => createEffect(() => i() === selected() && moved() && el.scrollIntoView({ block: 'nearest' }))}
                class={`${appMenuItem} ${i() === selected() ? 'bg-primary/15 text-foreground ring-1 ring-inset ring-primary/20' : 'text-foreground hover:bg-accent/70'}`}
                onMouseEnter={() => setIndex(i())}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(current()!, s)}
              >
                <PickableMark of={s} />
                <span class="truncate" dir="auto">{s.label}</span>
                <span class="truncate text-xs text-muted-foreground">{s.sub}</span>
              </button>
            )}
          </For>
        </div>
      </Show>

      <div class={`rounded-t-lg border border-b-0 border-input text-xs max-md:rounded-t-3xl ${appComposerStrip}`}>
      <div class="flex items-center gap-2 py-1.5 pe-1.5 ps-3">
        <MessageAvatar name={props.entry.bot.display_name || props.entry.bot.username} avatar={props.entry.bot.avatar} user={props.entry.bot} class="size-5 text-[9px]" />
        <span class="shrink-0 font-semibold text-foreground" dir="auto">
          {props.entry.bot.display_name || props.entry.bot.username}
        </span>
        <span role={told() ? 'alert' : undefined} class={`line-clamp-2 min-w-0 flex-1 ${told() ? 'text-destructive' : 'text-muted-foreground'}`}>
          <Show when={!told() && isRemoteUser(props.entry.bot)}>{t('commands.runsOn', { domain: props.entry.bot.home_domain! })} · </Show>
          <bdi>{error() || hint() || props.entry.description}</bdi>
          <Show when={!error() && completing()}> · {t('common.loading')}</Show>
        </span>
        <IconButton size="sm" icon="fa-solid fa-xmark" label={t('commands.form.close')} onClick={() => props.onClose(false)} />
      </div>
      <Show when={props.encrypted}>
        <p class="flex items-baseline gap-1.5 px-3 pb-2 text-foreground/90" data-command-not-encrypted>
          <Icon class="fa-solid fa-lock-open text-[10px] text-warning" aria-hidden="true" />
          {t('commands.form.notEncrypted', { bot: props.entry.bot.display_name || props.entry.bot.username })}
        </p>
      </Show>
      </div>

      <div class="app-composer flex items-end gap-2 rounded-b-lg border border-input bg-card/80 p-2 ps-3 backdrop-blur-md max-md:rounded-b-3xl">
        <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <span class="py-1 text-sm font-semibold text-primary" dir="auto">/{props.entry.name}</span>
          <For each={shown()}>
            {(o) => (
              <label
                class={`flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-md border text-sm transition-colors ${
                  checked() && errorOf(o) && !(focused() === o.name && suggestions().length) ? 'border-destructive' : focused() === o.name ? 'border-primary/60' : 'border-border/70'
                }`}
              >
                <span class="shrink-0 bg-muted/60 px-2 py-1 text-xs leading-5 text-muted-foreground" dir="auto">{o.name}</span>
                <input
                  ref={(el) => {
                    inputs.set(o.name, el);
                    onCleanup(() => inputs.delete(o.name));
                  }}
                  type="text"
                  inputmode={o.type === T.integer && !mustPick(o) ? 'numeric' : o.type === T.number && !mustPick(o) ? 'decimal' : 'text'}
                  autocomplete="off"
                  dir="auto"
                  value={fields[o.name]?.text ?? ''}
                  readOnly={busy()}
                  aria-invalid={checked() && !!errorOf(o)}
                  aria-description={o.description}
                  size={Math.min(40, Math.max(8, (fields[o.name]?.text ?? '').length + 1))}
                  class="min-w-0 max-w-full bg-transparent py-1 pe-2 text-foreground outline-none max-md:text-base"
                  onFocus={() => setFocused(o.name)}
                  onBlur={() => setFocused((f) => (f === o.name ? '' : f))}
                  onInput={(e) => type(o, e.currentTarget.value)}
                  onKeyDown={(e) => onKeyDown(e, o)}
                />
              </label>
            )}
          </For>
          <For each={hidden()}>
            {(o) => (
              <button
                type="button"
                class="flex items-center gap-1 rounded-md border border-dashed border-border px-2 py-1 text-xs leading-5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                title={o.description}
                onClick={() => add(o.name)}
              >
                <Icon class="fa-solid fa-plus text-[9px]" aria-hidden="true" />
                <span dir="auto">{o.name}</span>
              </button>
            )}
          </For>
        </div>
        <button
          ref={submitEl}
          type="button"
          disabled={busy()}
          class="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50 max-md:size-9 max-md:rounded-full"
          title={t('common.send')}
          aria-label={t('common.send')}
          onClick={() => void submit()}
        >
          <Icon class="fa-solid fa-paper-plane text-sm" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
