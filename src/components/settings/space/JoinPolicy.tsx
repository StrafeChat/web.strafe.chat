import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import {
  FEDERATION_ANYONE,
  FEDERATION_INSTANCES_MAX,
  FEDERATION_LISTED,
  FEDERATION_LOCAL_ONLY,
  listSpaceInstances,
  patchSpace,
  removeOutsiders,
  type InstanceMembers,
  type PatchSpaceInput,
  type Space,
} from '../../../api/spaces';
import { t } from '../../../i18n';
import { translateCaughtApiError } from '../../../lib/formatApiError';
import { confirmDialog } from '../../../stores/confirmDialog';
import { addOrUpdateSpace } from '../../../stores/spaces';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Input } from '../../ui/Input';
import { settingsGroupFrame, settingsRowIcon, settingsRowShell, settingsSectionTitle } from '../settingsChrome';

interface Props {
  spaceId: string;
  space: Space | undefined;
  /** The instance hosting the space. */
  host: string;
  canManage: boolean;
  canKick: boolean;
  onError: (msg: string) => void;
}

const CHOICES = [
  { policy: FEDERATION_ANYONE, key: 'anyone' },
  { policy: FEDERATION_LOCAL_ONLY, key: 'localOnly' },
  { policy: FEDERATION_LISTED, key: 'listed' },
] as const;

/** What someone types or pastes for an instance: its address, or a name on it. */
const domainOf = (raw: string) => raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/^.*@/, '');

const errorText = (e: unknown) => translateCaughtApiError(e, t).join(' ') || t('common.saveFailed');

/** Space settings → Moderation: which instances' accounts may join, and those already here from
 * others. Changing it removes nobody. */
export const JoinPolicy: Component<Props> = (props) => {
  const [busy, setBusy] = createSignal('');
  // "These instances" is saved with the first one added: the server keeps no empty list.
  const [choosing, setChoosing] = createSignal(false);
  const [draft, setDraft] = createSignal('');
  const [draftError, setDraftError] = createSignal('');
  const [counts, setCounts] = createSignal<InstanceMembers[]>([]);
  const [kept, setKept] = createSignal(0);

  const saved = () => props.space?.federation_policy ?? FEDERATION_ANYONE;
  const policy = () => (choosing() ? FEDERATION_LISTED : saved());
  const listed = createMemo(() => (saved() === FEDERATION_LISTED ? (props.space?.federation_instances ?? []) : []));

  let asked = 0;
  async function count() {
    const mine = ++asked;
    try {
      const got = await listSpaceInstances(props.spaceId);
      if (mine === asked) setCounts(got.filter((r) => r.domain !== props.host));
    } catch (e) {
      if (mine === asked) props.onError(errorText(e));
    }
  }
  createEffect(
    on([() => props.spaceId, policy, () => listed().join()], ([id], before) => {
      if (before?.[0] !== id) setChoosing(false);
      setKept(0);
      if (policy() !== FEDERATION_ANYONE) void count();
      else {
        asked++;
        setCounts([]);
      }
    })
  );
  onCleanup(() => asked++);

  const outsiders = createMemo(() => counts().filter((r) => !r.admitted));
  const outsiderCount = () => outsiders().reduce((n, r) => n + r.members + r.bots, 0);
  const rows = createMemo(() => {
    const here = counts();
    if (policy() !== FEDERATION_LISTED) return here;
    return [...listed().map((domain) => here.find((r) => r.domain === domain) ?? { domain, members: 0, bots: 0, admitted: true }), ...here.filter((r) => !listed().includes(r.domain))];
  });

  async function save(what: string, body: PatchSpaceInput) {
    if (!props.canManage || busy()) return false;
    setBusy(what);
    props.onError('');
    try {
      addOrUpdateSpace(await patchSpace(props.spaceId, body));
      setChoosing(false);
      return true;
    } catch (e) {
      props.onError(errorText(e));
      return false;
    } finally {
      setBusy('');
    }
  }

  function choose(next: number) {
    if (next === policy()) return;
    if (next === FEDERATION_LISTED) setChoosing(true);
    else if (next === saved()) setChoosing(false);
    else void save('policy', { federation_policy: next });
  }

  const setList = (what: string, list: string[]) => save(what, { federation_policy: FEDERATION_LISTED, federation_instances: list });

  async function add() {
    const domain = domainOf(draft());
    if (!domain) return;
    if (domain === props.host) return setDraftError(t('joinPolicy.ownInstance'));
    if (listed().includes(domain)) return setDraftError(t('joinPolicy.alreadyListed'));
    if (listed().length >= FEDERATION_INSTANCES_MAX) return setDraftError(t('joinPolicy.tooMany', { max: FEDERATION_INSTANCES_MAX }));
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*(:\d{1,5})?$/.test(domain)) return setDraftError(t('joinPolicy.notDomain'));
    if (await setList('add', [...listed(), domain])) setDraft('');
  }

  async function removeAll() {
    const ok = await confirmDialog({
      title: t('joinPolicy.removeTitle', { count: outsiderCount() }),
      body: t('joinPolicy.removeBody'),
      confirmLabel: t('joinPolicy.remove'),
      tone: 'danger',
    });
    if (!ok || busy()) return;
    setBusy('remove');
    props.onError('');
    try {
      let r;
      do r = await removeOutsiders(props.spaceId);
      while (r.remaining > 0 && r.removed > 0);
      setKept(r.kept);
    } catch (e) {
      props.onError(errorText(e));
    } finally {
      setBusy('');
      void count();
    }
  }

  const people = (r: InstanceMembers) =>
    [r.members && t('discover.members', { count: r.members }), r.bots && t('joinPolicy.bots', { count: r.bots })].filter(Boolean).join(' · ') || t('joinPolicy.nobodyYet');

  return (
    <section class="space-y-3" data-join-policy>
      <h3 class={settingsSectionTitle}>{t('joinPolicy.title')}</h3>
      <p class="text-xs text-muted-foreground">{t('joinPolicy.hint')}</p>
      <div class="space-y-1.5" role="radiogroup" aria-label={t('joinPolicy.title')}>
        <For each={CHOICES}>
          {(choice) => {
            const on = () => policy() === choice.policy;
            return (
              <button
                type="button"
                role="radio"
                aria-checked={on()}
                disabled={!props.canManage || !!busy()}
                class={`${settingsRowShell} w-full text-start transition-colors ${on() ? 'ring-1 ring-inset ring-primary/50' : ''} disabled:opacity-60`}
                onClick={() => choose(choice.policy)}
              >
                <div class={`${settingsRowIcon} ${on() ? 'text-primary' : ''}`}>
                  <Icon class={`fa-solid ${on() ? 'fa-circle-dot' : 'fa-circle'} text-sm`} aria-hidden="true" />
                </div>
                <div class="min-w-0 flex-1">
                  <p class="text-[15px] font-semibold text-foreground [overflow-wrap:anywhere]">{t(`joinPolicy.${choice.key}.title`, { domain: props.host })}</p>
                  <p class="mt-0.5 text-xs leading-snug text-muted-foreground">{t(`joinPolicy.${choice.key}.description`, { domain: props.host })}</p>
                </div>
              </button>
            );
          }}
        </For>
      </div>

      <Show when={policy() === FEDERATION_LISTED || (policy() === FEDERATION_LOCAL_ONLY && rows().length > 0)}>
        <div class={`${settingsGroupFrame} space-y-1`}>
          <Show when={policy() === FEDERATION_LISTED}>
            <form
              class="flex items-start gap-2 p-2"
              onSubmit={(e) => {
                e.preventDefault();
                void add();
              }}
            >
              <Input
                value={draft()}
                placeholder="chat.example.com"
                aria-label={t('joinPolicy.addLabel')}
                autocomplete="off"
                autocapitalize="none"
                spellcheck={false}
                dir="ltr"
                disabled={!props.canManage}
                error={draftError()}
                onInput={(e) => {
                  setDraft(e.currentTarget.value);
                  setDraftError('');
                }}
              />
              <Button type="submit" class="h-10 shrink-0" loading={busy() === 'add'} disabled={!props.canManage || !draft().trim()}>
                {t('common.add')}
              </Button>
            </form>
          </Show>
          <For each={rows()} fallback={<p class="px-3 pb-3 text-xs text-muted-foreground">{t('joinPolicy.addFirst')}</p>}>
            {(r) => {
              const onList = () => listed().includes(r.domain);
              return (
                <div class="flex min-h-11 items-center gap-3 px-3 py-1.5" data-instance={r.domain}>
                  <Icon class={`fa-solid ${r.admitted && saved() !== FEDERATION_ANYONE ? 'fa-circle-check text-emerald-500' : 'fa-globe text-muted-foreground'} shrink-0 text-xs`} aria-hidden="true" />
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-sm text-foreground" title={r.domain}><bdi>{r.domain}</bdi></p>
                    <p class="text-xs text-muted-foreground">{people(r)}{r.admitted ? '' : ` · ${t('joinPolicy.noMore')}`}</p>
                  </div>
                  <Show when={policy() === FEDERATION_LISTED && props.canManage}>
                    <Show
                      when={onList()}
                      fallback={
                        <Button size="sm" variant="outline" loading={busy() === r.domain} disabled={!!busy()} onClick={() => void setList(r.domain, [...listed(), r.domain])}>
                          {t('joinPolicy.allow')}
                        </Button>
                      }
                    >
                      <Show when={listed().length > 1}>
                        <IconButton label={t('spaceSettings.bots.remove', { name: r.domain })} icon="fa-solid fa-xmark" disabled={!!busy()} onClick={() => void setList(r.domain, listed().filter((d) => d !== r.domain))} />
                      </Show>
                    </Show>
                  </Show>
                </div>
              );
            }}
          </For>
        </div>
      </Show>

      <Show when={outsiderCount() > 0}>
        <div class="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/20 p-3" data-outsiders>
          <p class="min-w-0 flex-1 basis-56 text-xs leading-snug text-muted-foreground">
            {kept() > 0 ? t('joinPolicy.kept', { count: kept() }) : t('joinPolicy.stay', { count: outsiderCount() })}
          </p>
          <Show when={props.canKick && kept() === 0}>
            <Button size="sm" variant="outline" class="shrink-0" loading={busy() === 'remove'} disabled={!!busy()} onClick={() => void removeAll()}>
              {t('joinPolicy.removeThem')}
            </Button>
          </Show>
        </div>
      </Show>
    </section>
  );
};
