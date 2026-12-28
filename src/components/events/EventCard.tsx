import type { Component } from 'solid-js';
import { createSignal, For, Show } from 'solid-js';
import { A } from '@solidjs/router';
import { deleteEvent, REMINDERS, type RsvpStatus, type SpaceEvent } from '../../api/events';
import { currentLanguage, formatDate, formatNumber, t } from '../../i18n';
import { openRoomLink } from '../../lib/openRoomLink';
import { deviceTimeZone } from '../../lib/zonedTime';
import { confirmDialog } from '../../stores/confirmDialog';
import { isMenuOpenFor, showMenuAt, type ContextMenuItem } from '../../stores/contextMenu';
import { attemptEvent, dropEvent, eventsNow, isOn, isOver, setRsvp } from '../../stores/events';
import { spaceMembers } from '../../stores/spaceMembers';
import { spaces } from '../../stores/spaces';
import { roomTypeIcon } from '../layout/spaceRooms/RoomTypeIcon';
import { guardClick, MessageBody } from '../messageList/MessageBody';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { IconButton } from '../ui/IconButton';
import { EventDialog } from './EventDialog';
import { EventPeopleDialog } from './EventPeopleDialog';

/** "Thu 24 Dec, 20:00 – 22:00", in the reader's language and timezone or a given one. */
export function eventTimes(e: SpaceEvent, timeZone?: string): string {
  const format = new Intl.DateTimeFormat(currentLanguage(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    ...(timeZone ? { timeZone, timeZoneName: 'short' } : {}),
  });
  return format.formatRange(new Date(e.start_at), new Date(e.end_at));
}

const ANSWERS: { status: RsvpStatus; icon: string; label: string; count: (e: SpaceEvent) => number }[] = [
  { status: 'going', icon: 'fa-check', label: 'events.going', count: (e) => e.going_count },
  { status: 'interested', icon: 'fa-star', label: 'events.interested', count: (e) => e.interested_count },
  { status: 'declined', icon: 'fa-xmark', label: 'events.declined', count: (e) => e.declined_count },
];

export const EventCard: Component<{ event: SpaceEvent; canManage?: boolean; showSpace?: boolean }> = (props) => {
  const e = () => props.event;
  const [busy, setBusy] = createSignal(false);
  const [open, setOpen] = createSignal(false);
  const [editing, setEditing] = createSignal(false);
  const [people, setPeople] = createSignal<RsvpStatus | null>(null);
  let menuEl: HTMLButtonElement | undefined;
  let remindEl: HTMLButtonElement | undefined;
  const space = () => spaces.spaces.find((s) => s.id === e().space_id);
  const room = () => (e().room_id ? spaces.spaceRoomsBySpaceId[e().space_id]?.find((r) => r.id === e().room_id) : undefined);
  const mine = () => e().rsvp?.status;
  const full = () => e().capacity !== null && e().going_count >= e().capacity! && mine() !== 'going';
  const elsewhere = () => {
    const own = eventTimes(e(), e().timezone);
    return own === eventTimes(e(), deviceTimeZone()) ? '' : own;
  };
  const link = () => (/^https?:\/\/\S+$/i.test(e().location ?? '') ? e().location! : '');
  const long = () => e().description.length > 280 || e().description.split('\n').length > 4;

  async function answer(status: RsvpStatus) {
    if (busy()) return;
    setBusy(true);
    await setRsvp(e(), mine() === status ? null : { status, remind_minutes: status === 'declined' ? null : (e().rsvp?.remind_minutes ?? null) });
    setBusy(false);
  }

  const remindLabel = (m: number | null) => t(m === null ? 'events.remind.none' : `events.remind.m${m}`);
  function openReminders() {
    if (!remindEl) return;
    const start = Date.parse(e().start_at);
    const current = e().rsvp;
    if (!current) return;
    const items: ContextMenuItem[] = [null, ...REMINDERS]
      // A weekly event has another start next week.
      .filter((m) => m === null || m === current.remind_minutes || e().recurrence || start - m * 60_000 > eventsNow())
      .map((m) => ({
        label: remindLabel(m),
        checked: current.remind_minutes === m,
        onClick: () => void setRsvp(e(), { status: current.status, remind_minutes: m }),
      }));
    showMenuAt(remindEl, items, { label: t('events.remind.label') });
  }

  async function remove() {
    const ok = await confirmDialog({
      title: t('events.deleteTitle'),
      body: t(e().recurrence ? 'events.deleteSeriesBody' : 'events.deleteBody', { title: e().title }),
      confirmLabel: t('events.delete'),
      tone: 'danger',
      icon: 'fa-solid fa-trash',
    });
    if (ok && (await attemptEvent(() => deleteEvent(e().space_id, e().id)))) dropEvent(e().id);
  }

  function openMenu() {
    if (!menuEl) return;
    showMenuAt(
      menuEl,
      [
        ...(isOver(e()) ? [] : [{ label: t('events.edit'), icon: 'fa-pencil', onClick: () => setEditing(true) }]),
        { label: t('events.delete'), icon: 'fa-trash', danger: true, onClick: () => void remove() },
      ],
      { align: 'end', label: e().title }
    );
  }

  return (
    <article class="overflow-hidden rounded-xl border border-border/80 bg-card/50" data-event={e().id}>
      <Show when={e().cover}>
        {(src) => <img src={src()} alt="" loading="lazy" decoding="async" class="aspect-[16/5] w-full bg-muted/40 object-cover" />}
      </Show>
      <div class="p-3.5">
        <div class="flex items-start gap-3">
          <div class="flex w-11 shrink-0 flex-col items-center overflow-hidden rounded-lg border border-border/80 bg-background/60 text-center" aria-hidden="true">
            <span class="w-full bg-primary/20 py-0.5 text-[10px] font-semibold uppercase leading-tight text-foreground">
              {formatDate(e().start_at, { month: 'short' })}
            </span>
            <span class="py-1 text-lg font-semibold leading-tight text-foreground">{formatDate(e().start_at, { day: 'numeric' })}</span>
          </div>
          <div class="min-w-0 flex-1">
            <Show when={props.showSpace && space()}>
              {(s) => (
                <A href={`/spaces/${s().id}/events`} class="block truncate text-xs font-medium text-muted-foreground hover:text-foreground hover:underline">
                  {s().name}
                </A>
              )}
            </Show>
            <h2 class="break-words text-[15px] font-semibold leading-snug text-foreground">
              <bdi>{e().title}</bdi>
            </h2>
            <p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
              <Show when={isOn(e())}>
                <span class="font-medium text-primary">{t('events.now')}</span>
              </Show>
              <time dateTime={e().start_at}>{eventTimes(e())}</time>
              <Show when={e().recurrence}>
                <span class="inline-flex items-center gap-1">
                  <Icon class="fa-solid fa-repeat text-[11px]" aria-hidden="true" />
                  {t('events.weekly')}
                </span>
              </Show>
            </p>
            <Show when={elsewhere()}>
              <p class="text-xs text-muted-foreground/80">{elsewhere()}</p>
            </Show>
          </div>
          <Show when={props.canManage}>
            <IconButton
              ref={(el) => (menuEl = el)}
              size="sm"
              icon="fa-solid fa-ellipsis"
              label={t('events.more')}
              aria-haspopup="menu"
              aria-expanded={isMenuOpenFor(menuEl)}
              onClick={openMenu}
            />
          </Show>
        </div>

        <Show when={room() || e().location}>
          <p class="mt-2.5 flex min-w-0 items-center gap-1.5 text-sm text-foreground/90">
            <Show
              when={room()}
              fallback={
                <>
                  <Icon class={`fa-solid ${link() ? 'fa-link' : 'fa-map-pin'} shrink-0 text-xs text-muted-foreground`} aria-hidden="true" />
                  <Show when={link()} fallback={<span class="min-w-0 break-words">{e().location}</span>}>
                    <a href={link()} target="_blank" rel="noopener noreferrer" class="min-w-0 truncate text-primary hover:underline" onClick={guardClick(link())}>
                      {link().replace(/^https?:\/\//i, '')}
                    </a>
                  </Show>
                </>
              }
            >
              {(r) => (
                <button
                  type="button"
                  class="flex min-w-0 items-center gap-1.5 rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => void openRoomLink({ roomId: r().id, spaceId: e().space_id, messageId: null })}
                >
                  {roomTypeIcon(r())}
                  <span class="truncate">{r().name}</span>
                </button>
              )}
            </Show>
          </p>
        </Show>

        <Show when={e().description}>
          <div dir="auto" class={`mt-2 break-words text-sm text-foreground/90 ${long() && !open() ? 'line-clamp-4' : ''}`}>
            <MessageBody text={e().description} participants={spaceMembers.bySpaceId[e().space_id]} spaceRoles={space()?.roles} embedded />
          </div>
          <Show when={long()}>
            <button type="button" class="mt-0.5 text-xs font-medium text-primary hover:underline" aria-expanded={open()} onClick={() => setOpen(!open())}>
              {t(open() ? 'events.showLess' : 'saved.showMore')}
            </button>
          </Show>
        </Show>

        <div class="mt-3 flex flex-wrap items-center gap-2">
          <Show when={!isOver(e())}>
            <For each={ANSWERS}>
              {(a) => (
                <Button
                  size="sm"
                  variant={mine() === a.status ? 'primary' : 'outline'}
                  aria-pressed={mine() === a.status}
                  disabled={busy() || (a.status === 'going' && full())}
                  onClick={() => void answer(a.status)}
                >
                  <Icon class={`fa-solid ${a.icon} text-xs`} aria-hidden="true" />
                  {a.status === 'going' && full() ? t('events.full') : t(a.label)}
                </Button>
              )}
            </For>
            <Show when={mine() && mine() !== 'declined'}>
              <Button
                ref={(el: HTMLButtonElement) => (remindEl = el)}
                size="sm"
                variant="ghost"
                aria-haspopup="menu"
                aria-expanded={isMenuOpenFor(remindEl)}
                aria-label={`${t('events.remind.label')}: ${remindLabel(e().rsvp?.remind_minutes ?? null)}`}
                onClick={openReminders}
              >
                <Icon class="fa-solid fa-bell text-xs" aria-hidden="true" />
                {remindLabel(e().rsvp?.remind_minutes ?? null)}
              </Button>
            </Show>
          </Show>
        </div>
        <div class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <For each={ANSWERS}>
            {(a) => (
              <Show when={a.count(e()) > 0 || (a.status === 'going' && e().capacity !== null)}>
                <button type="button" class="rounded enabled:hover:text-foreground enabled:hover:underline" disabled={a.count(e()) === 0 || (a.status === 'declined' && !props.canManage)} onClick={() => setPeople(a.status)}>
                  {a.status === 'going' && e().capacity !== null
                    ? t('events.goingOf', { going: formatNumber(e().going_count), capacity: formatNumber(e().capacity!) })
                    : t(`events.count.${a.status}`, { count: a.count(e()) })}
                </button>
              </Show>
            )}
          </For>
        </div>
      </div>
      <Show when={editing()}>
        <EventDialog spaceId={e().space_id} event={e()} onClose={() => setEditing(false)} />
      </Show>
      <Show when={people()}>{(status) => <EventPeopleDialog canManage={props.canManage} event={e()} status={status()} onClose={() => setPeople(null)} />}</Show>
    </article>
  );
};
