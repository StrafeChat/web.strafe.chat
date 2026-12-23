import type { Component } from 'solid-js';
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import {
  createEvent,
  deleteEventCover,
  updateEvent,
  uploadEventCover,
  type EventInput,
  type SpaceEvent,
} from '../../api/events';
import { t } from '../../i18n';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { canViewSpaceRoom } from '../../lib/spaceRoomsNav';
import { deviceTimeZone, timeZones, zonedField, zonedTime } from '../../lib/zonedTime';
import { putEvent } from '../../stores/events';
import { spaces } from '../../stores/spaces';
import { appDialogActions } from '../../theme/appChrome';
import { Button } from '../ui/Button';
import { fieldLabelClass, Input } from '../ui/Input';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { Select } from '../ui/Select';
import { Textarea } from '../ui/Textarea';
import { Toggle } from '../ui/Toggle';

const DAY = 24 * 60 * 60 * 1000;
/** The rooms an event can be in: text, voice and forum. */
const ROOM_TYPES = [3, 4, 7];

/** Creates an event, or edits one. Times are written in the event's timezone. */
export const EventDialog: Component<{ spaceId: string; event?: SpaceEvent; onClose: () => void }> = (props) => {
  // Opened for one event, never changed under it.
  /* eslint-disable solid/reactivity */
  const was = props.event;
  const spaceId = props.spaceId;
  /* eslint-enable solid/reactivity */
  const hour = 60 * 60 * 1000;
  // On the hour, at least one hour from now.
  const soon = Math.ceil(Date.now() / hour) * hour + hour;
  const zone = was?.timezone ?? deviceTimeZone();
  const initial = {
    start: zonedField(was?.start_at ?? new Date(soon), zone),
    end: zonedField(was?.end_at ?? new Date(soon + hour), zone),
  };
  const rooms = createMemo(() =>
    (spaces.spaceRoomsBySpaceId[spaceId] ?? [])
      .filter((r) => r.id === was?.room_id || (ROOM_TYPES.includes(r.type) && canViewSpaceRoom(r, spaceId)))
      .sort((a, b) => a.position - b.position)
  );

  const [title, setTitle] = createSignal(was?.title ?? '');
  const [description, setDescription] = createSignal(was?.description ?? '');
  const [timezone, setTimezone] = createSignal(zone);
  const [start, setStart] = createSignal(initial.start);
  const [end, setEnd] = createSignal(initial.end);
  const [weekly, setWeekly] = createSignal(was?.recurrence === 'weekly');
  // '' is somewhere else: the location field.
  const [roomId, setRoomId] = createSignal(was ? (was.room_id ?? '') : (rooms()[0]?.id ?? ''));
  const [location, setLocation] = createSignal(was?.location ?? '');
  const [capacity, setCapacity] = createSignal(was?.capacity ? String(was.capacity) : '');
  const [onDiscover, setOnDiscover] = createSignal(was?.on_discover ?? false);
  const [cover, setCover] = createSignal<{ file?: File; url: string } | null>(was?.cover ? { url: was.cover } : null);
  const [saving, setSaving] = createSignal(false);
  const [errors, setErrors] = createSignal<Record<string, string>>({});
  // Made already, when only its picture failed: saving again must not make a second one.
  let saved = was;
  let fileInput: HTMLInputElement | undefined;
  const release = () => {
    const c = cover();
    if (c?.file) URL.revokeObjectURL(c.url);
  };
  onCleanup(release);

  /** A new start takes the end along, so that the event keeps its length. */
  function moveStart(value: string) {
    const length = Date.parse(`${end()}Z`) - Date.parse(`${start()}Z`);
    const to = Date.parse(`${value}Z`);
    setStart(value);
    if (length > 0 && !Number.isNaN(to)) setEnd(new Date(to + length).toISOString().slice(0, 16));
  }

  function pickCover(file: File | undefined) {
    if (!file) return;
    release();
    setCover({ file, url: URL.createObjectURL(file) });
  }

  async function submit(ev: Event) {
    ev.preventDefault();
    if (saving()) return;
    const from = zonedTime(start(), timezone());
    const to = zonedTime(end(), timezone());
    const places = capacity().trim() ? Number(capacity()) : 0;
    const wrong: Record<string, string> = {};
    if (!title().trim()) wrong.title = t('events.errors.title');
    if (!from) wrong.start = t('events.errors.time');
    if (!to || (from && to <= from)) wrong.end = t('events.errors.endFirst');
    else if (to.getTime() <= Date.now()) wrong.end = t('events.errors.past');
    else if (from && to.getTime() - from.getTime() > (weekly() ? 7 : 31) * DAY) wrong.end = t(weekly() ? 'events.errors.tooLongWeekly' : 'events.errors.tooLong');
    if (!roomId() && !location().trim()) wrong.location = t('events.errors.location');
    if (!Number.isInteger(places) || places < 0 || places > 100_000 || (capacity().trim() && places === 0)) wrong.capacity = t('events.errors.capacity');
    setErrors(wrong);
    if (Object.keys(wrong).length || !from || !to) return;

    const input: EventInput = {
      title: title().trim(),
      description: description().trim(),
      timezone: timezone(),
      capacity: places,
      on_discover: onDiscover(),
      // Only what changed: the hour a weekly event was given is its first week's.
      ...(!saved || start() !== initial.start || end() !== initial.end || timezone() !== zone
        ? { start_at: from.toISOString(), end_at: to.toISOString() }
        : {}),
      ...(!saved || weekly() !== (saved.recurrence === 'weekly') ? { recurrence: weekly() ? 'weekly' : '' } : {}),
      ...(roomId() ? { room_id: roomId() } : { room_id: '', location: location().trim() }),
    };
    setSaving(true);
    try {
      saved = saved ? await updateEvent(spaceId, saved.id, input) : await createEvent(spaceId, input);
      putEvent(saved);
      const c = cover();
      if (c?.file) putEvent(await uploadEventCover(spaceId, saved.id, c.file));
      else if (!c && saved.cover) putEvent(await deleteEventCover(spaceId, saved.id));
      props.onClose();
    } catch (err) {
      setErrors({ form: translateCaughtApiError(err, t).join(' ') || t('saved.failedBody') });
    } finally {
      setSaving(false);
    }
  }

  const switchRow = (label: string, hint: string, checked: () => boolean, set: (on: boolean) => void) => (
    <div class="flex items-start justify-between gap-4">
      <div class="min-w-0">
        <p class={fieldLabelClass}>{label}</p>
        <p class="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Toggle label={label} checked={checked()} onChange={set} />
    </div>
  );

  return (
    <ResponsiveDialog
      size="lg"
      onClose={props.onClose}
      dismissible={!saving()}
      title={t(was ? 'events.edit' : 'events.create')}
      icon="fa-solid fa-calendar-days"
    >
      <form onSubmit={(ev) => void submit(ev)} class="space-y-4" novalidate>
        <Input
          label={t('events.fields.title')}
          value={title()}
          maxLength={100}
          error={errors().title}
          data-autofocus
          onInput={(ev) => setTitle(ev.currentTarget.value)}
        />
        <div class="grid gap-4 sm:grid-cols-2">
          <Input type="datetime-local" label={t('events.fields.start')} value={start()} error={errors().start} onInput={(ev) => moveStart(ev.currentTarget.value)} />
          <Input type="datetime-local" label={t('events.fields.end')} value={end()} error={errors().end} onInput={(ev) => setEnd(ev.currentTarget.value)} />
          <Select label={t('events.fields.timezone')} value={timezone()} onValueChange={setTimezone}>
            <For each={timeZones(zone, deviceTimeZone())}>{(z) => <option value={z}>{z.replace(/_/g, ' ')}</option>}</For>
          </Select>
          <Select label={t('events.fields.repeat')} value={weekly() ? 'weekly' : ''} onValueChange={(v) => setWeekly(v === 'weekly')}>
            <option value="">{t('events.once')}</option>
            <option value="weekly">{t('events.weekly')}</option>
          </Select>
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <Select label={t('events.fields.where')} value={roomId()} onValueChange={setRoomId}>
            <option value="">{t('events.elsewhere')}</option>
            <For each={rooms()}>{(r) => <option value={r.id}>{r.type === 4 ? r.name : `#${r.name}`}</option>}</For>
          </Select>
          <Show when={!roomId()}>
            <Input
              label={t('events.fields.location')}
              value={location()}
              maxLength={300}
              placeholder={t('events.locationPlaceholder')}
              error={errors().location}
              onInput={(ev) => setLocation(ev.currentTarget.value)}
            />
          </Show>
        </div>
        <Textarea
          label={t('events.fields.description')}
          rows={4}
          maxLength={2000}
          value={description()}
          onInput={(ev) => setDescription(ev.currentTarget.value)}
        />
        <Input
          label={t('events.fields.capacity')}
          type="number"
          inputMode="numeric"
          min={1}
          max={100000}
          placeholder={t('events.noLimit')}
          value={capacity()}
          error={errors().capacity}
          onInput={(ev) => setCapacity(ev.currentTarget.value)}
        />
        <div class="space-y-1.5">
          <p class={fieldLabelClass}>{t('events.fields.cover')}</p>
          <Show when={cover()}>
            {(c) => <img src={c().url} alt="" class="aspect-[16/5] w-full rounded-lg border border-border/80 bg-muted/40 object-cover" />}
          </Show>
          <input
            ref={(el) => (fileInput = el)}
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            class="hidden"
            onChange={(ev) => {
              pickCover(ev.currentTarget.files?.[0]);
              ev.currentTarget.value = '';
            }}
          />
          <div class="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => fileInput?.click()}>
              {t(cover() ? 'events.changeCover' : 'events.addCover')}
            </Button>
            <Show when={cover()}>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  release();
                  setCover(null);
                }}
              >
                {t('common.remove')}
              </Button>
            </Show>
          </div>
        </div>
        {switchRow(t('events.fields.discover'), t('events.discoverHint'), onDiscover, setOnDiscover)}
        <Show when={errors().form}>
          <p role="alert" class="text-sm text-destructive">{errors().form}</p>
        </Show>
        <div class={appDialogActions}>
          <Button variant="ghost" disabled={saving()} onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={saving()}>
            {t(was ? 'common.save' : 'events.create')}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
};
