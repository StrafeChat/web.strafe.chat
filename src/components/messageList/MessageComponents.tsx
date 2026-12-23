import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, createUniqueId, For, Index, Match, on, onCleanup, Show, Switch } from 'solid-js';
import { Portal } from 'solid-js/web';
import { COMPONENT_TYPE, type MessageComponent } from '../../api/messages';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole } from '../../api/spaces';
import { t } from '../../i18n';
import { safeHttpUrl } from '../../lib/embeds/messageEmbeds';
import { pickPeople, pickRoles, pickRooms, type Pickable } from '../../lib/pickables';
import { pressComponent, pressState, type PressedMessage } from '../../stores/botCommands';
import { resolveCustomEmoji } from '../../stores/customEmojis';
import { isExternalLink, requestOpenExternalLink } from '../../stores/externalLink';
import { spaces as spacesStore } from '../../stores/spaces';
import { appMenuIndicator, appMenuItem, appMenuPanel, zLayer } from '../../theme/appChrome';
import { Emoji } from '../emoji/Emoji';
import { createAnchoredPanel } from '../ui/anchoredPanel';
import { Button, buttonClass } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { FieldError, inputBaseClass } from '../ui/Input';
import { PickableMark } from './PickableMark';

const T = COMPONENT_TYPE;
const CUSTOM_PREFIX = 'custom:';
/** A menu this long gets a search field, as one of people, roles or rooms always does. */
const SEARCH_FROM = 11;
const MAX_ROWS = 50;
/** A bot that answers sooner than this shows no spinner: it would only flicker. */
const SPINNER_MS = 250;

export interface MessageComponentsProps {
  rows: MessageComponent[];
  message: PressedMessage;
  spaceId?: string;
  participants?: RoomParticipant[];
  spaceRoles?: SpaceRole[];
}

/**
 * The buttons and menus of a bot's message. Rows and what is in them are drawn by place, not by
 * identity: a bot that counts presses changes them all the time, and a click or an open menu
 * has to outlive that.
 */
export const MessageComponents: Component<MessageComponentsProps> = (props) => {
  const press = () => pressState(props.message.id);
  const [slow, setSlow] = createSignal(false);
  createEffect(
    on(
      () => press()?.busy,
      (busy) => {
        setSlow(false);
        if (!busy) return;
        const timer = setTimeout(() => setSlow(true), SPINNER_MS);
        onCleanup(() => clearTimeout(timer));
      }
    )
  );
  const spinning = (c: MessageComponent) => slow() && press()?.customId === c.custom_id;
  const send = (c: MessageComponent, values?: string[]) => void pressComponent(props.message, c, values);
  return (
    <div class="mt-1.5 flex min-w-0 flex-col gap-1.5" data-message-components aria-busy={!!press()?.busy}>
      <Index each={props.rows}>
        {(row) => (
          <div class="flex min-w-0 flex-wrap gap-1.5">
            <Index each={row().components ?? []}>
              {(c) => (
                <Switch
                  fallback={
                    // One this version does not know is left out.
                    <Show when={c().type >= T.stringSelect && c().type <= T.roomSelect && c().type !== T.textInput}>
                      <SelectMenu
                        of={c()}
                        spinning={spinning(c())}
                        spaceId={props.spaceId}
                        participants={props.participants}
                        spaceRoles={props.spaceRoles}
                        onPick={(values) => send(c(), values)}
                      />
                    </Show>
                  }
                >
                  <Match when={c().type === T.button && c().style === 5}>
                    <LinkButton of={c()} />
                  </Match>
                  <Match when={c().type === T.button}>
                    <Button
                      size="sm"
                      variant={VARIANTS[c().style ?? 2] ?? 'secondary'}
                      class={`${WRAPS} relative`}
                      disabled={!!c().disabled}
                      data-component={c().custom_id}
                      onClick={() => send(c())}
                    >
                      <span class={`inline-flex min-w-0 items-center gap-1.5 ${spinning(c()) ? 'invisible' : ''}`}>
                        <Face of={c()} />
                      </span>
                      <Show when={spinning(c())}>
                        <Icon class="fa-solid fa-spinner fa-spin absolute text-sm" aria-hidden="true" />
                      </Show>
                    </Button>
                  </Match>
                </Switch>
              )}
            </Index>
          </div>
        )}
      </Index>
      <FieldError message={press()?.error} />
    </div>
  );
};

const VARIANTS: Record<number, 'primary' | 'secondary' | 'success' | 'destructive'> = { 1: 'primary', 2: 'secondary', 3: 'success', 4: 'destructive' };
/** A long label breaks onto more lines rather than out of a phone's screen. */
const WRAPS = '!h-auto min-h-8 max-w-full py-1 max-md:min-h-9';

const ComponentEmoji: Component<{ emoji: string }> = (props) => {
  const custom = () => (props.emoji.startsWith(CUSTOM_PREFIX) ? props.emoji.slice(CUSTOM_PREFIX.length) : undefined);
  return (
    <Show when={custom()} fallback={<Emoji emoji={props.emoji} noTitle class="!m-0 !size-4 shrink-0" />}>
      {(id) => (
        <Show when={resolveCustomEmoji(id())}>
          {(e) => <img src={e().url} alt={`:${e().name}:`} class="size-4 shrink-0 object-contain" draggable={false} loading="lazy" />}
        </Show>
      )}
    </Show>
  );
};

const Face: Component<{ of: MessageComponent }> = (props) => (
  <>
    <Show when={props.of.emoji}>{(emoji) => <ComponentEmoji emoji={emoji()} />}</Show>
    <Show when={props.of.label}>
      <span class="min-w-0 [overflow-wrap:anywhere]" dir="auto">{props.of.label}</span>
    </Show>
  </>
);

const LinkButton: Component<{ of: MessageComponent }> = (props) => (
  <Show
    when={!props.of.disabled && safeHttpUrl(props.of.url)}
    fallback={
      <Button size="sm" variant="secondary" class={WRAPS} disabled>
        <Face of={props.of} />
      </Button>
    }
  >
    {(url) => (
      <a
        href={url()}
        target="_blank"
        rel="noopener noreferrer nofollow"
        title={url()}
        class={buttonClass('secondary', 'sm', WRAPS)}
        onClick={(e) => {
          if (e.shiftKey || !isExternalLink(url())) return;
          e.preventDefault();
          requestOpenExternalLink(url());
        }}
      >
        <Face of={props.of} />
        <Icon class="fa-solid fa-arrow-up-right-from-square text-xs opacity-70" aria-hidden="true" />
      </a>
    )}
  </Show>
);

interface Choice extends Pickable {
  emoji?: string;
}

const SelectMenu: Component<{
  of: MessageComponent;
  spinning: boolean;
  spaceId?: string;
  participants?: RoomParticipant[];
  spaceRoles?: SpaceRole[];
  onPick: (values: string[]) => void;
}> = (props) => {
  const listId = `component-menu-${createUniqueId()}`;
  const [open, setOpen] = createSignal(false);
  const [query, setQuery] = createSignal('');
  const [active, setActive] = createSignal(0);
  let triggerEl: HTMLButtonElement | undefined;
  let panelEl: HTMLDivElement | undefined;
  let searchEl: HTMLInputElement | undefined;

  const least = () => props.of.min_values ?? 1;
  const most = () => Math.max(1, least(), props.of.max_values ?? 1);
  const several = () => most() > 1;
  const searches = () => props.of.type !== T.stringSelect || (props.of.options?.length ?? 0) >= SEARCH_FROM;
  const placeholder = () => props.of.placeholder || t('commands.components.choose');

  const options = (): Choice[] => (props.of.options ?? []).map((o) => ({ label: o.label, sub: o.description, value: o.value, emoji: o.emoji }));
  const preset = () => {
    const on = new Set((props.of.options ?? []).filter((o) => o.default).map((o) => o.value));
    return options().filter((o) => on.has(o.value));
  };
  /** What was sent last, which stays in the menu, and what is ticked in it while it is open. */
  const [picked, setPicked] = createSignal<Choice[]>(preset());
  const [draft, setDraft] = createSignal<Choice[]>([]);
  // Another menu took this one's place, or its choices changed.
  createEffect(on(() => JSON.stringify([props.of.type, props.of.custom_id, props.of.options]), () => setPicked(preset()), { defer: true }));
  createEffect(() => props.of.disabled && setOpen(false));

  const choices = createMemo((): Choice[] => {
    if (!open()) return [];
    const q = query().trim().toLowerCase();
    switch (props.of.type) {
      case T.stringSelect:
        return options().filter((o) => o.label.toLowerCase().includes(q) || o.sub?.toLowerCase().includes(q));
      case T.userSelect:
        return pickPeople(props.participants, q).slice(0, MAX_ROWS);
      case T.roleSelect:
        return pickRoles(props.spaceRoles, q).slice(0, MAX_ROWS);
      case T.roomSelect:
        return pickRooms(props.spaceId ? spacesStore.spaceRoomsBySpaceId[props.spaceId] : [], q, props.of.room_types).slice(0, MAX_ROWS);
      default: {
        const roles = pickRoles(props.spaceRoles, q);
        return [...pickPeople(props.participants, q).slice(0, Math.max(MAX_ROWS - roles.length, 25)), ...roles].slice(0, MAX_ROWS * 2);
      }
    }
  });
  createEffect(on(query, () => setActive(0), { defer: true }));
  const chosen = (c: Choice) => (several() ? draft() : picked()).some((x) => x.value === c.value);
  const full = () => several() && draft().length >= most();

  function show() {
    if (props.of.disabled || open()) return;
    setQuery('');
    setDraft(picked());
    setOpen(true);
    setActive(Math.max(0, choices().findIndex(chosen)));
  }
  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) triggerEl?.focus({ preventScroll: true });
  }
  function submit(list: Choice[]) {
    setPicked(list);
    close(true);
    props.onPick(list.map((c) => c.value));
  }
  function pick(c: Choice) {
    if (!several()) return submit(least() === 0 && chosen(c) ? [] : [c]);
    if (chosen(c)) setDraft((d) => d.filter((x) => x.value !== c.value));
    else if (!full()) setDraft((d) => [...d, c]);
  }

  const panelStyle = createAnchoredPanel({
    open,
    trigger: () => triggerEl,
    panel: () => panelEl,
    onClose: close,
    // On a touch screen the keyboard would cover the list before anyone has read it.
    onPlaced: () => (searchEl && !window.matchMedia('(pointer: coarse)').matches ? searchEl : panelEl)?.focus({ preventScroll: true }),
  });

  function onKeyDown(e: KeyboardEvent) {
    if (e.isComposing) return;
    const onButton = (e.target as HTMLElement).tagName === 'BUTTON';
    const last = choices().length - 1;
    const inSearch = e.target === searchEl;
    if (e.key === 'ArrowDown') setActive(active() >= last ? 0 : active() + 1);
    else if (e.key === 'ArrowUp') setActive(active() <= 0 ? Math.max(0, last) : active() - 1);
    else if (e.key === 'Home' && !inSearch) setActive(0);
    else if (e.key === 'End' && !inSearch) setActive(Math.max(0, last));
    else if ((e.key === 'Enter' || (e.key === ' ' && !inSearch)) && !onButton) {
      const c = choices()[active()];
      if (c) pick(c);
    } else {
      if (e.key === 'Tab' && !several()) close(true);
      return;
    }
    e.preventDefault();
  }
  const activeId = () => (choices().length ? `${listId}-${active()}` : undefined);

  return (
    <>
      <button
        ref={triggerEl}
        type="button"
        class={`${inputBaseClass} min-h-10 max-w-sm cursor-pointer items-center gap-2 px-3 py-1.5 text-start disabled:cursor-not-allowed disabled:opacity-50`}
        aria-haspopup="listbox"
        aria-expanded={open()}
        aria-label={picked().length ? `${placeholder()}: ${picked().map((c) => c.label).join(', ')}` : undefined}
        disabled={!!props.of.disabled}
        data-component={props.of.custom_id}
        onClick={() => (open() ? close(false) : show())}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          show();
        }}
      >
        <Show when={picked().length} fallback={<span class="min-w-0 flex-1 truncate text-muted-foreground"><bdi>{placeholder()}</bdi></span>}>
          <span class="flex min-w-0 flex-1 items-center gap-1.5">
            <Show when={picked().length === 1 && picked()[0]!.emoji}>{(emoji) => <ComponentEmoji emoji={emoji()} />}</Show>
            <span class="min-w-0 truncate"><bdi>{picked().map((c) => c.label).join(', ')}</bdi></span>
          </span>
        </Show>
        <Icon
          class={`fa-solid ${props.spinning ? 'fa-spinner fa-spin' : 'fa-chevron-down'} ${appMenuIndicator} text-muted-foreground transition-transform ${open() ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      <Show when={open()}>
        <Portal mount={document.body}>
          <div
            ref={panelEl}
            tabIndex={-1}
            class={`fixed ${zLayer.popover} ${appMenuPanel} flex flex-col outline-none`}
            style={panelStyle()}
            data-component-menu={props.of.custom_id}
            onKeyDown={onKeyDown}
          >
            <Show when={searches()}>
              <input
                ref={(el) => {
                  searchEl = el;
                  onCleanup(() => (searchEl = undefined));
                }}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={activeId()}
                aria-label={t('common.search')}
                placeholder={t('common.search')}
                autocomplete="off"
                dir="auto"
                value={query()}
                class={`${inputBaseClass} mb-1.5 h-9 shrink-0 px-3 max-md:text-base`}
                onInput={(e) => setQuery(e.currentTarget.value)}
              />
            </Show>
            <div
              id={listId}
              role="listbox"
              aria-label={placeholder()}
              aria-multiselectable={several()}
              class="min-h-0 max-h-72 flex-1 overflow-y-auto overscroll-contain"
            >
              <For
                each={choices()}
                fallback={<p class="px-3 py-2 text-sm text-muted-foreground">{t('commands.components.nothing')}</p>}
              >
                {(c, i) => (
                  <div
                    id={`${listId}-${i()}`}
                    ref={(el) => createEffect(() => i() === active() && el.scrollIntoView({ block: 'nearest' }))}
                    role="option"
                    aria-selected={chosen(c)}
                    aria-disabled={full() && !chosen(c)}
                    class={`${appMenuItem} cursor-pointer text-foreground ${i() === active() ? 'bg-accent/70' : ''} ${full() && !chosen(c) ? 'opacity-50' : ''}`}
                    onMouseMove={() => setActive(i())}
                    onClick={() => pick(c)}
                  >
                    <Show when={c.emoji}>{(emoji) => <ComponentEmoji emoji={emoji()} />}</Show>
                    <PickableMark of={c} />
                    <span class="min-w-0 flex-1">
                      <span class="block truncate"><bdi>{c.label}</bdi></span>
                      <Show when={c.sub}>
                        <span class="block truncate text-xs text-muted-foreground"><bdi>{c.sub}</bdi></span>
                      </Show>
                    </span>
                    <Show when={chosen(c)}>
                      <Icon class={`fa-solid fa-check ${appMenuIndicator} text-primary`} aria-hidden="true" />
                    </Show>
                  </div>
                )}
              </For>
            </div>
            <Show when={several()}>
              <div class="mt-1.5 flex shrink-0 items-center justify-between gap-2 border-t border-border/60 px-1.5 pt-1.5">
                <span class="text-xs tabular-nums text-muted-foreground" aria-live="polite">
                  {draft().length}/{most()}
                </span>
                <Button size="sm" disabled={draft().length < least()} onClick={() => submit(draft())}>
                  {t('common.done')}
                </Button>
              </div>
            </Show>
          </div>
        </Portal>
      </Show>
    </>
  );
};
