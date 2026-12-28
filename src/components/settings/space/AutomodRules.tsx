import type { Component } from 'solid-js';
import { createEffect, createSignal, For, on, onCleanup, Show } from 'solid-js';
import {
  AUTOMOD_MAX_ENTRIES,
  AUTOMOD_MAX_NAME,
  AUTOMOD_MAX_NOTICE,
  AUTOMOD_MAX_RULES,
  createAutomodRule,
  deleteAutomodRule,
  listAutomodRules,
  replaceAutomodRule,
  type AutomodRule,
  type AutomodRuleInput,
} from '../../../api/automod';
import type { SpaceRole, SpaceRoom } from '../../../api/spaces';
import { t } from '../../../i18n';
import { durationLabel, durationOptions, TIMEOUT_CHOICES } from '../../../lib/durations';
import { translateCaughtApiError } from '../../../lib/formatApiError';
import { customRolesHighestFirst } from '../../../lib/roleOrder';
import { confirmDialog } from '../../../stores/confirmDialog';
import { canTimeOutIn } from '../../../stores/timeouts';
import { appDialogActions, zLayer } from '../../../theme/appChrome';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { FieldError, Input } from '../../ui/Input';
import { MenuSelect } from '../../ui/MenuSelect';
import { ResponsiveDialog } from '../../ui/ResponsiveDialog';
import { Textarea } from '../../ui/Textarea';
import { Toggle } from '../../ui/Toggle';
import { settingsRowIcon, settingsRowShell, settingsSectionTitle } from '../settingsChrome';
import { ChipPicker, roleChips, roomChips, writableRooms } from './ChipPicker';

interface Props {
  spaceId: string;
  roles: SpaceRole[];
  rooms: SpaceRoom[];
  onError: (msg: string) => void;
}

/** What the server says is wrong with an entry (equinox internal/automod), by how it begins. */
const ENTRY_PROBLEMS: [string, string][] = [
  ['that is not a domain', 'automodRules.notDomain'],
  ['a word or phrase can be up to', 'automodRules.entryTooLong'],
  ['a * can only be', 'automodRules.starInside'],
  ['that would match', 'automodRules.entryTooBroad'],
  ['there is nothing to match', 'automodRules.entryTooBroad'],
];

function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : '';
  const problem = ENTRY_PROBLEMS.find(([start]) => raw.startsWith(start));
  const entry = /: "(.*)"$/s.exec(raw)?.[1]?.replace(/\\(["\\])/g, '$1');
  if (problem && entry !== undefined) return t(problem[1], { entry });
  if (raw.startsWith(`a rule can have up to ${AUTOMOD_MAX_ENTRIES} entries`)) return t('automodRules.tooManyEntries', { max: AUTOMOD_MAX_ENTRIES });
  return translateCaughtApiError(err, t).join(' ') || t('common.saveFailed');
}

const input = ({ id: _id, ...rule }: AutomodRule): AutomodRuleInput => rule;

/** Space settings → Moderation: the space's own lists of words and links. */
export const AutomodRules: Component<Props> = (props) => {
  const [rules, setRules] = createSignal<AutomodRule[] | null>(null);
  const [failed, setFailed] = createSignal('');
  const [busy, setBusy] = createSignal('');
  const [editing, setEditing] = createSignal<AutomodRule | 'new' | null>(null);

  async function load(live: () => boolean = () => true) {
    setFailed('');
    try {
      const got = await listAutomodRules(props.spaceId);
      if (live()) setRules(got);
    } catch (e) {
      if (live()) setFailed(errorText(e));
    }
  }
  createEffect(
    on(
      () => props.spaceId,
      () => {
        let live = true;
        onCleanup(() => (live = false));
        setRules(null);
        void load(() => live);
      }
    )
  );

  const put = (rule: AutomodRule) => setRules((list) => (list?.some((r) => r.id === rule.id) ? list.map((r) => (r.id === rule.id ? rule : r)) : [...(list ?? []), rule]));

  async function run(id: string, action: () => Promise<void>) {
    if (busy()) return;
    setBusy(id);
    props.onError('');
    try {
      await action();
    } catch (e) {
      props.onError(errorText(e));
    } finally {
      setBusy('');
    }
  }

  const toggle = (rule: AutomodRule, enabled: boolean) =>
    void run(rule.id, async () => {
      put(await replaceAutomodRule(props.spaceId, rule.id, { ...input(rule), enabled }));
    });

  async function remove(rule: AutomodRule) {
    const ok = await confirmDialog({
      title: t('automodRules.deleteTitle', { name: rule.name }),
      body: t('automodRules.deleteBody'),
      confirmLabel: t('common.delete'),
      tone: 'danger',
    });
    if (!ok) return;
    await run(rule.id, async () => {
      await deleteAutomodRule(props.spaceId, rule.id);
      setRules((list) => list?.filter((r) => r.id !== rule.id) ?? null);
    });
  }

  const summary = (r: AutomodRule) =>
    [
      r.action === 'timeout' ? t('automodRules.does.timeout', { duration: durationLabel(r.timeout ?? 0) }) : t(`automodRules.does.${r.action}`),
      t(r.kind === 'words' ? 'automodRules.countWords' : r.allow_only ? 'automodRules.countAllowed' : 'automodRules.countDomains', { count: r.entries.length }),
    ].join(' · ');

  return (
    <section class="space-y-3" data-automod-rules>
      <h3 class={settingsSectionTitle}>{t('automodRules.title')}</h3>
      <p class="text-xs text-muted-foreground">{t('automodRules.hint')}</p>
      <Show
        when={rules()}
        fallback={
          <Show when={failed()} fallback={<p class="text-sm text-muted-foreground">{t('common.loading')}</p>}>
            <p class="text-sm text-muted-foreground">{failed()}</p>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              {t('common.retry')}
            </Button>
          </Show>
        }
      >
        {(list) => (
          <>
            <Show when={list().length}>
              <div class="space-y-1.5">
                <For each={list()}>
                  {(rule) => (
                    <div class={settingsRowShell} data-automod-rule={rule.name}>
                      <div class={`${settingsRowIcon} max-sm:hidden`}>
                        <Icon class={`fa-solid ${rule.kind === 'words' ? 'fa-message' : 'fa-link-slash'} text-sm`} aria-hidden="true" />
                      </div>
                      <div class="min-w-0 flex-1">
                        <p class="truncate text-[15px] font-semibold text-foreground" dir="auto">{rule.name}</p>
                        <p class="mt-0.5 text-xs leading-snug text-muted-foreground">{summary(rule)}</p>
                      </div>
                      <div class="flex shrink-0 items-center gap-1">
                        <IconButton size="sm" icon="fa-solid fa-pen" label={t('automodRules.edit', { name: rule.name })} disabled={!!busy()} onClick={() => setEditing(rule)} />
                        <IconButton size="sm" icon="fa-solid fa-trash" label={t('automodRules.delete', { name: rule.name })} disabled={!!busy()} onClick={() => void remove(rule)} />
                        <div class="ms-2">
                          <Toggle checked={rule.enabled} disabled={!!busy()} label={rule.name} onChange={(on) => toggle(rule, on)} />
                        </div>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </Show>
            <Button size="sm" variant="outline" disabled={list().length >= AUTOMOD_MAX_RULES} onClick={() => setEditing('new')}>
              <Icon class="fa-solid fa-plus text-xs" aria-hidden="true" />
              {t('automodRules.add')}
            </Button>
            <Show when={list().length >= AUTOMOD_MAX_RULES}>
              <p class="text-xs text-muted-foreground">{t('automodRules.full', { max: AUTOMOD_MAX_RULES })}</p>
            </Show>
          </>
        )}
      </Show>
      <Show when={editing()} keyed>
        {(rule) => (
          <RuleDialog
            {...props}
            rule={rule === 'new' ? undefined : rule}
            onSaved={(saved) => {
              put(saved);
              setEditing(null);
            }}
            onClose={() => setEditing(null)}
          />
        )}
      </Show>
    </section>
  );
};

const RuleDialog: Component<Props & { rule?: AutomodRule; onSaved: (rule: AutomodRule) => void; onClose: () => void }> = (props) => {
  // The dialog is made anew for each rule, so what it starts from never changes under it.
  const was = props.rule;
  const [name, setName] = createSignal(was?.name ?? '');
  const [kind, setKind] = createSignal<AutomodRule['kind']>(was?.kind ?? 'words');
  const [entries, setEntries] = createSignal(was?.entries.join('\n') ?? '');
  const [allowOnly, setAllowOnly] = createSignal(was?.allow_only ?? false);
  const [action, setAction] = createSignal<AutomodRule['action']>(was?.action ?? 'block');
  const [timeout, setTimeoutLength] = createSignal(String(was?.timeout || 600));
  const [notice, setNotice] = createSignal(was?.notice ?? '');
  const [roles, setRoles] = createSignal(was?.exempt_roles ?? []);
  const [rooms, setRooms] = createSignal(was?.exempt_rooms ?? []);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');

  const lines = () => entries().split('\n').map((l) => l.trim()).filter(Boolean);
  const incomplete = () => !name().trim() || (lines().length === 0 && !(kind() === 'links' && allowOnly()));
  // Only who may time people out may have a rule do it; one that does already may stay.
  const actions = () => (['warn', 'block', 'timeout'] as const).filter((a) => a !== 'timeout' || was?.action === 'timeout' || canTimeOutIn(props.spaceId));
  const lengths = () => {
    const own = was?.timeout;
    return durationOptions(own && !TIMEOUT_CHOICES.includes(own) ? [...TIMEOUT_CHOICES, own].sort((a, b) => a - b) : TIMEOUT_CHOICES);
  };

  async function save(e: Event) {
    e.preventDefault();
    if (busy() || incomplete()) return;
    setBusy(true);
    setError('');
    const rule: AutomodRuleInput = {
      name: name().trim(),
      enabled: was?.enabled ?? true,
      kind: kind(),
      entries: lines(),
      action: action(),
      notice: notice().trim(),
      exempt_roles: roles(),
      exempt_rooms: rooms(),
      ...(kind() === 'links' ? { allow_only: allowOnly() } : {}),
      ...(action() === 'timeout' ? { timeout: Number(timeout()) } : {}),
    };
    try {
      props.onSaved(was ? await replaceAutomodRule(props.spaceId, was.id, rule) : await createAutomodRule(props.spaceId, rule));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <ResponsiveDialog
      size="lg"
      zClass={zLayer.modalStacked}
      onClose={() => !busy() && props.onClose()}
      dismissible={!busy()}
      title={was ? t('automodRules.editTitle') : t('automodRules.newTitle')}
    >
      <form onSubmit={save} class="space-y-4" data-automod-rule-form>
        <Input
          label={t('automodRules.name')}
          placeholder={t('automodRules.namePlaceholder')}
          maxLength={AUTOMOD_MAX_NAME}
          value={name()}
          disabled={busy()}
          onInput={(e) => setName(e.currentTarget.value)}
        />
        <MenuSelect
          label={t('automodRules.looksFor')}
          value={kind() === 'words' ? 'words' : allowOnly() ? 'allow' : 'links'}
          disabled={busy()}
          options={[
            { value: 'words', label: t('automodRules.kinds.words') },
            { value: 'links', label: t('automodRules.kinds.links') },
            { value: 'allow', label: t('automodRules.kinds.allow') },
          ]}
          onValueChange={(v) => {
            setKind(v === 'words' ? 'words' : 'links');
            setAllowOnly(v === 'allow');
          }}
        />
        <Textarea
          label={t(kind() === 'words' ? 'automodRules.words' : 'automodRules.domains')}
          hint={t(kind() === 'words' ? 'automodRules.wordsHint' : allowOnly() ? 'automodRules.allowHint' : 'automodRules.domainsHint')}
          rows={6}
          class="font-mono text-sm"
          dir="auto"
          spellcheck={false}
          autocapitalize="off"
          value={entries()}
          disabled={busy()}
          onInput={(e) => setEntries(e.currentTarget.value)}
        />
        <MenuSelect
          label={t('automodRules.action')}
          value={action()}
          disabled={busy()}
          options={actions().map((a) => ({ value: a, label: t(`automodRules.actions.${a}`) }))}
          onValueChange={(v) => setAction(v as AutomodRule['action'])}
        />
        <Show when={action() === 'timeout'}>
          <MenuSelect label={t('timeouts.duration')} value={timeout()} options={lengths()} onValueChange={setTimeoutLength} disabled={busy()} />
        </Show>
        <Input
          label={t('automodRules.notice')}
          placeholder={t('automodRules.noticePlaceholder')}
          maxLength={AUTOMOD_MAX_NOTICE}
          value={notice()}
          disabled={busy()}
          onInput={(e) => setNotice(e.currentTarget.value)}
        />
        <div class="space-y-2">
          <p class="text-sm font-medium text-foreground">{t('automodRules.exempt')}</p>
          <ChipPicker
            options={roleChips(customRolesHighestFirst(props.roles))}
            chosen={roles()}
            addLabel={t('spaceSettings.bots.addRole')}
            empty={t('automodRules.exemptNobody')}
            onChange={setRoles}
          />
          <ChipPicker options={roomChips(writableRooms(props.rooms))} chosen={rooms()} addLabel={t('spaceSettings.bots.addRoom')} onChange={setRooms} />
        </div>
        <FieldError message={error()} />
        <div class={appDialogActions}>
          <Button type="button" variant="outline" onClick={() => props.onClose()} disabled={busy()}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={busy()} disabled={busy() || incomplete()}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
};
