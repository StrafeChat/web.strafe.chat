import type { Component } from 'solid-js';
import { createMemo, createSignal, For, Match, Show, Switch, untrack } from 'solid-js';
import {
  cancelRecoveryPrompt,
  recoveryPrompt,
  submitRecoveryPrompt,
} from '../stores/recoveryPrompt';
import { formatRecoveryCode, isWellFormedRecoveryCode, normalizeRecoveryCode, RECOVERY_CODE_LENGTH } from '../lib/e2ee/recoveryCode';
import { checkPassphrase, MIN_PASSPHRASE_LENGTH, passphraseStrength } from '../lib/e2ee/passphrase';
import { useLocation } from '@solidjs/router';
import { auth } from '../stores/auth';
import { ResponsiveDialog } from './ui/ResponsiveDialog';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { appDialogActions, zLayer } from '../theme/appChrome';
import { t } from '../i18n';

/**
 * The three key-backup dialogs, over one frame: show a new recovery code, ask for one, or ask
 * for the old PIN while migrating an account that predates the current scheme.
 *
 * Both "ask" views offer a way out that isn't the answer - Later, and "I don't have it" - so a
 * user who can't answer is never stuck in a dialog. The flow in stores/e2eeBackup treats those
 * as different outcomes; see RecoveryCancelReason.
 */

const codeBlock =
  'select-all rounded-lg border border-border bg-muted/40 px-4 py-3 text-center font-mono text-base leading-relaxed tracking-[0.18em] break-all';

const ShowCodeView: Component<{ code: string }> = (props) => {
  const [copied, setCopied] = createSignal(false);
  const [saved, setSaved] = createSignal(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(props.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard can be blocked; the code is selectable, and Download still works.
    }
  }

  function download() {
    // A Blob URL rather than a data: URL so the filename is honoured everywhere. The anchor
    // has to be in the document for Firefox to act on a synthetic click, and the URL must
    // outlive that click - revoking it in the same tick cancels the download in some browsers.
    const blob = new Blob([`${t('recovery.codeFileHeading')}\n\n${props.code}\n`], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'strafe-recovery-code.txt';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 0);
    setSaved(true);
  }

  return (
    <div class="space-y-4">
      <p class={codeBlock} dir="ltr">
        {props.code}
      </p>
      <div class="flex gap-2">
        <Button type="button" variant="outline" class="flex-1" onClick={copy}>
          <i class={`fa-solid ${copied() ? 'fa-check' : 'fa-copy'} text-xs`} aria-hidden="true" />
          {copied() ? t('common.copied') : t('common.copy')}
        </Button>
        <Button type="button" variant="outline" class="flex-1" onClick={download}>
          <i class="fa-solid fa-download text-xs" aria-hidden="true" />
          {t('recovery.download')}
        </Button>
      </div>
      <p class="text-xs leading-snug text-muted-foreground">{t('recovery.codeWarning')}</p>
      <label class="flex cursor-pointer items-start gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          class="mt-0.5 size-4 accent-primary"
          checked={saved()}
          onChange={(e) => setSaved((e.target as HTMLInputElement).checked)}
        />
        <span>{t('recovery.savedConfirm')}</span>
      </label>
      <div class={appDialogActions}>
        <Button type="button" disabled={!saved()} onClick={() => submitRecoveryPrompt('')}>
          {t('common.done')}
        </Button>
      </div>
    </div>
  );
};

const EnterCodeView: Component<{ error?: string; withPassphrase?: boolean; mode: 'code' | 'passphrase'; onMode: (m: 'code' | 'passphrase') => void }> = (props) => {
  const [value, setValue] = createSignal('');
  const [malformed, setMalformed] = createSignal(false);
  const [phrase, setPhrase] = createSignal('');

  const complete = () => normalizeRecoveryCode(value()).length === RECOVERY_CODE_LENGTH;

  /**
   * Re-group as the user types, keeping the caret where they left it.
   *
   * Rewriting the value on every keystroke otherwise slides the caret to the end, which makes
   * correcting one wrong character in a 34-character code effectively impossible - and after
   * a mistyped code that is exactly what someone is trying to do. The caret is tracked by how
   * many code characters precede it, since the dashes move around.
   */
  function handleInput(e: InputEvent) {
    const el = e.currentTarget as HTMLInputElement;
    const raw = el.value;
    const caret = el.selectionStart ?? raw.length;
    const codeCharsBefore = normalizeRecoveryCode(raw.slice(0, caret)).length;
    const formatted = formatRecoveryCode(raw);

    setValue(formatted);
    setMalformed(false);

    let seen = 0;
    let position = formatted.length;
    for (let i = 0; i < formatted.length; i++) {
      if (seen === codeCharsBefore) {
        position = i;
        break;
      }
      if (formatted[i] !== '-') seen++;
    }
    // After the value prop lands, or Solid's update would overwrite the selection.
    queueMicrotask(() => el.setSelectionRange(position, position));
  }

  async function submit(e: Event) {
    e.preventDefault();
    if (!complete()) return;
    // Checksum first: a typo should read as a typo, not as "wrong code", which a user hears
    // as "your history is gone".
    if (!(await isWellFormedRecoveryCode(value()))) {
      setMalformed(true);
      return;
    }
    setMalformed(false);
    submitRecoveryPrompt(JSON.stringify({ kind: 'code', secret: value() }));
  }

  function submitPhrase(e: Event) {
    e.preventDefault();
    if (!phrase().trim()) return;
    submitRecoveryPrompt(JSON.stringify({ kind: 'passphrase', secret: phrase() }));
  }

  // Switching between the two: offered only when the backup has a passphrase.
  const switcher = () => (
    <Show when={props.withPassphrase}>
      <button
        type="button"
        class="text-xs font-medium text-primary hover:underline"
        onClick={() => props.onMode(props.mode === 'code' ? 'passphrase' : 'code')}
        data-recovery-mode-switch
      >
        {props.mode === 'code' ? t('recovery.usePassphraseInstead') : t('recovery.useCodeInstead')}
      </button>
    </Show>
  );

  const actions = (canSubmit: boolean) => (
    <div class="flex flex-wrap items-center justify-between gap-2">
      <Button type="button" variant="ghost" size="sm" onClick={() => cancelRecoveryPrompt('lostCode')}>
        {props.withPassphrase ? t('recovery.lostBoth') : t('recovery.lostCode')}
      </Button>
      <div class="flex gap-2">
        <Button type="button" variant="outline" onClick={() => cancelRecoveryPrompt('dismissed')}>
          {t('recovery.later')}
        </Button>
        <Button type="submit" disabled={!canSubmit}>
          {t('recovery.unlock')}
        </Button>
      </div>
    </div>
  );

  return (
    <Show
      when={props.mode === 'code'}
      fallback={
        <form onSubmit={submitPhrase} class="space-y-4" data-recovery-passphrase-form>
          <Input
            type="password"
            label={t('recovery.passphrase')}
            autocomplete="current-password"
            spellcheck={false}
            value={phrase()}
            onInput={(e) => setPhrase((e.target as HTMLInputElement).value)}
            error={props.error || undefined}
            autofocus
          />
          {switcher()}
          {actions(!!phrase().trim())}
        </form>
      }
    >
    <form onSubmit={submit} class="space-y-4">
      <Input
        label={t('recovery.code')}
        autocomplete="off"
        autocapitalize="characters"
        autocorrect="off"
        spellcheck={false}
        placeholder={t('recovery.codePlaceholder')}
        // dir=ltr: the code is a fixed left-to-right sequence, and in an RTL locale the input
        // would otherwise render its groups in the opposite order to the one shown on setup.
        dir="ltr"
        class="text-center font-mono tracking-[0.15em] uppercase"
        value={value()}
        onInput={handleInput}
        error={(malformed() ? t('recovery.codeMalformed') : props.error) || undefined}
        autofocus
      />
      {switcher()}
      {actions(complete())}
    </form>
    </Show>
  );
};

/** Strength meter labels, by passphraseStrength's 0..4. */
const STRENGTH_KEYS = ['recovery.strength0', 'recovery.strength1', 'recovery.strength2', 'recovery.strength3', 'recovery.strength4'] as const;
const STRENGTH_TONE = ['bg-destructive', 'bg-destructive', 'bg-warning', 'bg-emerald-500', 'bg-emerald-500'];

/**
 * Choose a passphrase, twice, with the rules said up front and checked as you type. Used by the
 * first-run setup and by settings. Resolves through `onDone`.
 */
const PassphraseForm: Component<{ onDone: (passphrase: string) => void; onBack: () => void; backLabel: string; submitLabel: string }> = (props) => {
  const [first, setFirst] = createSignal('');
  const [second, setSecond] = createSignal('');
  const [touched, setTouched] = createSignal(false);
  const personal = () => [auth.user?.username ?? '', auth.user?.display_name ?? ''].filter(Boolean);
  const problem = createMemo(() => checkPassphrase(first(), personal()));
  const strength = createMemo(() => (problem() ? Math.min(1, passphraseStrength(first())) : Math.max(2, passphraseStrength(first()))));
  const mismatch = () => second().length > 0 && second() !== first();
  const ready = () => !problem() && second() === first();

  function submit(e: Event) {
    e.preventDefault();
    setTouched(true);
    if (!ready()) return;
    props.onDone(first());
  }

  return (
    <form onSubmit={submit} class="space-y-4" data-passphrase-form>
      <p class="text-sm leading-relaxed text-muted-foreground">{t('recovery.passphraseHint', { min: MIN_PASSPHRASE_LENGTH })}</p>
      <div class="space-y-1.5">
        <Input
          type="password"
          label={t('recovery.passphrase')}
          autocomplete="new-password"
          spellcheck={false}
          value={first()}
          onInput={(e) => setFirst((e.target as HTMLInputElement).value)}
          error={touched() && problem() ? t(`recovery.passphraseProblem.${problem()}`, { min: MIN_PASSPHRASE_LENGTH }) : undefined}
          autofocus
        />
        <Show when={first().length > 0}>
          <div class="flex items-center gap-2" aria-live="polite" data-passphrase-strength={strength()}>
            <div class="flex h-1.5 flex-1 gap-1">
              <For each={[1, 2, 3, 4]}>
                {(i) => <span class={`h-full flex-1 rounded-full ${strength() >= i ? STRENGTH_TONE[strength()] : 'bg-muted'}`} />}
              </For>
            </div>
            <span class="w-20 text-end text-[11px] text-muted-foreground">
              {problem() ? t(`recovery.passphraseProblemShort.${problem()}`) : t(STRENGTH_KEYS[strength()]!)}
            </span>
          </div>
        </Show>
      </div>
      <Input
        type="password"
        label={t('recovery.passphraseConfirm')}
        autocomplete="new-password"
        spellcheck={false}
        value={second()}
        onInput={(e) => setSecond((e.target as HTMLInputElement).value)}
        error={mismatch() && (touched() || second().length >= first().length) ? t('recovery.passphraseMismatch') : undefined}
      />
      <p class="flex gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-snug text-amber-200/90">
        <i class="fa-solid fa-triangle-exclamation mt-0.5 text-amber-400" aria-hidden="true" />
        <span>{t('recovery.passphraseWarning')}</span>
      </p>
      <div class={appDialogActions}>
        <Button type="button" variant="outline" onClick={props.onBack}>
          {props.backLabel}
        </Button>
        <Button type="submit" disabled={!first() || !second()}>
          {props.submitLabel}
        </Button>
      </div>
    </form>
  );
};

/** One reason on the welcome page: an icon, a heading and a sentence. */
const Point: Component<{ icon: string; title: string; body: string }> = (props) => (
  <li class="flex gap-3">
    <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
      <i class={`fa-solid ${props.icon} text-sm`} aria-hidden="true" />
    </span>
    <span class="min-w-0">
      <span class="block text-sm font-semibold text-foreground">{props.title}</span>
      <span class="mt-0.5 block text-sm leading-snug text-muted-foreground">{props.body}</span>
    </span>
  </li>
);

/** A choice card on the "how should it unlock" step. */
const Choice: Component<{ selected: boolean; icon: string; title: string; badge: string; body: string; onSelect: () => void; id: string }> = (props) => (
  <button
    type="button"
    role="radio"
    aria-checked={props.selected}
    data-setup-choice={props.id}
    class={`flex w-full gap-3 rounded-xl border p-3 text-start transition-colors ${
      props.selected ? 'border-primary bg-primary/10 ring-1 ring-primary/40' : 'border-border hover:border-primary/40 hover:bg-accent/40'
    }`}
    onClick={() => props.onSelect()}
  >
    <i class={`fa-solid ${props.icon} mt-0.5 w-5 text-center text-primary`} aria-hidden="true" />
    <span class="min-w-0 flex-1">
      <span class="flex flex-wrap items-center gap-2">
        <span class="text-sm font-semibold text-foreground">{props.title}</span>
        <span class="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{props.badge}</span>
      </span>
      <span class="mt-0.5 block text-xs leading-snug text-muted-foreground">{props.body}</span>
    </span>
    <span class={`mt-1 flex size-4 shrink-0 items-center justify-center rounded-full border ${props.selected ? 'border-primary' : 'border-muted-foreground/50'}`}>
      <Show when={props.selected}>
        <span class="size-2 rounded-full bg-primary" />
      </Show>
    </span>
  </button>
);

/**
 * A new account's introduction to encryption, ending in the backup's setup: what is encrypted
 * and why, why a backup and what locks it, then a passphrase or the recovery code alone. Settings
 * starts it at the choice (startAtChoice). Answers '' (code only) or the passphrase.
 */
const SetupIntroView: Component<{ startAtChoice: boolean }> = (props) => {
  // Where it starts is decided once: the dialog is keyed by prompt, so a new prompt is a new
  // instance of this view.
  const [step, setStep] = createSignal<'welcome' | 'backup' | 'passphrase'>(untrack(() => (props.startAtChoice ? 'backup' : 'welcome')));
  const [choice, setChoice] = createSignal<'passphrase' | 'code'>('passphrase');
  const heading = () =>
    step() === 'welcome' ? t('recovery.setup.welcomeTitle') : step() === 'backup' ? t('recovery.setup.backupTitle') : t('recovery.setup.passphraseTitle');

  return (
    <div class="space-y-5" data-e2ee-setup={step()}>
      <div class="space-y-1.5">
        <Show when={!props.startAtChoice}>
          <p class="text-[11px] font-semibold uppercase tracking-wider text-primary">
            {t('recovery.setup.stepOf', { n: step() === 'welcome' ? 1 : step() === 'backup' ? 2 : 3, total: 3 })}
          </p>
        </Show>
        <h2 id="e2ee-setup-title" class="text-xl font-semibold leading-snug text-foreground">
          {heading()}
        </h2>
      </div>
      <Switch>
        <Match when={step() === 'welcome'}>
          <p class="text-sm leading-relaxed text-muted-foreground">{t('recovery.setup.welcomeBody')}</p>
          <ul class="space-y-4">
            <Point icon="fa-lock" title={t('recovery.setup.pointPrivateTitle')} body={t('recovery.setup.pointPrivateBody')} />
            <Point icon="fa-key" title={t('recovery.setup.pointKeysTitle')} body={t('recovery.setup.pointKeysBody')} />
            <Point icon="fa-hashtag" title={t('recovery.setup.pointSpacesTitle')} body={t('recovery.setup.pointSpacesBody')} />
          </ul>
          <div class={appDialogActions}>
            <Button type="button" variant="ghost" onClick={() => cancelRecoveryPrompt('dismissed')}>
              {t('recovery.setup.notNow')}
            </Button>
            <Button type="button" onClick={() => setStep('backup')}>
              {t('recovery.setup.next')}
            </Button>
          </div>
        </Match>
        <Match when={step() === 'backup'}>
          <p class="text-sm leading-relaxed text-muted-foreground">{t('recovery.setup.backupBody')}</p>
          <p class="flex gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs leading-snug text-muted-foreground">
            <i class="fa-solid fa-shield-halved mt-0.5 text-primary" aria-hidden="true" />
            <span>{t('recovery.setup.backupLocked')}</span>
          </p>
          <div class="space-y-2" role="radiogroup" aria-label={t('recovery.setup.backupTitle')}>
            <Choice
              id="passphrase"
              selected={choice() === 'passphrase'}
              icon="fa-brain"
              title={t('recovery.setup.choicePassphrase')}
              badge={t('recovery.setup.choicePassphraseBadge')}
              body={t('recovery.setup.choicePassphraseBody')}
              onSelect={() => setChoice('passphrase')}
            />
            <Choice
              id="code"
              selected={choice() === 'code'}
              icon="fa-key"
              title={t('recovery.setup.choiceCode')}
              badge={t('recovery.setup.choiceCodeBadge')}
              body={t('recovery.setup.choiceCodeBody')}
              onSelect={() => setChoice('code')}
            />
          </div>
          <div class={appDialogActions}>
            <Show
              when={!props.startAtChoice}
              fallback={
                <Button type="button" variant="ghost" onClick={() => cancelRecoveryPrompt('dismissed')}>
                  {t('common.cancel')}
                </Button>
              }
            >
              <Button type="button" variant="ghost" onClick={() => setStep('welcome')}>
                {t('recovery.setup.back')}
              </Button>
            </Show>
            <Button type="button" onClick={() => (choice() === 'passphrase' ? setStep('passphrase') : submitRecoveryPrompt(''))}>
              {t('recovery.setup.continue')}
            </Button>
          </div>
        </Match>
        <Match when={step() === 'passphrase'}>
          <PassphraseForm
            onDone={(p) => submitRecoveryPrompt(p)}
            onBack={() => setStep('backup')}
            backLabel={t('recovery.setup.back')}
            submitLabel={t('recovery.setup.continue')}
          />
        </Match>
      </Switch>
    </div>
  );
};

const EnterPinView: Component<{ error?: string }> = (props) => {
  const [pin, setPin] = createSignal('');
  const [tooShort, setTooShort] = createSignal(false);

  function submit(e: Event) {
    e.preventDefault();
    const value = pin().trim();
    if (value.length < 6) {
      setTooShort(true);
      return;
    }
    setTooShort(false);
    setPin('');
    submitRecoveryPrompt(value);
  }

  return (
    <form onSubmit={submit} class="space-y-4">
      <Input
        type="password"
        label={t('recovery.pin')}
        inputmode="numeric"
        pattern="[0-9]*"
        autocomplete="off"
        autocapitalize="off"
        autocorrect="off"
        spellcheck={false}
        placeholder={t('recovery.pinPlaceholder')}
        class="text-center font-mono tracking-[0.35em] placeholder:font-sans placeholder:tracking-normal"
        value={pin()}
        maxlength={12}
        onInput={(e) => {
          setPin((e.target as HTMLInputElement).value);
          setTooShort(false);
        }}
        error={(tooShort() ? t('recovery.pinTooShort') : props.error) || undefined}
        autofocus
      />
      <div class="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => cancelRecoveryPrompt('lostCode')}>
          {t('recovery.lostPin')}
        </Button>
        <div class="flex gap-2">
          <Button type="button" variant="outline" onClick={() => cancelRecoveryPrompt('dismissed')}>
            {t('recovery.later')}
          </Button>
          <Button type="submit" disabled={pin().trim().length < 6}>
            {t('recovery.importOld')}
          </Button>
        </div>
      </div>
    </form>
  );
};

export const RecoveryModal: Component = () => {
  const location = useLocation();
  // The consent screen and the sign-in hand-offs are someone else's flow passing through:
  // a backup prompt over them hid the page the person came for. The prompt stays pending
  // and opens once they are back in the app.
  const heldBack = () => /^\/(oauth2|auth)\//.test(location.pathname);
  const pending = () => (heldBack() ? undefined : recoveryPrompt.pending);
  const kind = () => pending()?.kind;
  // The restore prompt's mode: a backup with a passphrase offers that first.
  const [mode, setMode] = createSignal<'code' | 'passphrase'>('code');
  let lastPending: unknown = null;
  const syncMode = () => {
    const p = pending();
    if (p && p !== lastPending) {
      lastPending = p;
      // A retry keeps the mode the person was in; a new prompt starts at the passphrase.
      if (!recoveryPrompt.lastSubmitError) setMode(p.withPassphrase ? 'passphrase' : 'code');
    }
    return p;
  };

  const title = () => {
    switch (kind()) {
      case 'showCode':
        return pending()?.withPassphrase ? t('recovery.createSpareTitle') : t('recovery.createTitle');
      case 'enterCode':
        return pending()?.purpose === 'unlock' ? t('recovery.unlockTitle') : t('recovery.restoreTitle');
      case 'choosePassphrase':
        return t('recovery.setup.passphraseTitle');
      default:
        return t('recovery.migrateTitle');
    }
  };

  const description = () => {
    switch (kind()) {
      case 'showCode':
        return pending()?.withPassphrase ? t('recovery.createSpareBody') : t('recovery.createBody');
      case 'enterCode':
        if (pending()?.purpose === 'unlock') return t('recovery.unlockBody');
        return pending()?.withPassphrase ? t('recovery.restoreBodyPassphrase') : t('recovery.restoreBody');
      case 'choosePassphrase':
        return undefined;
      default:
        return t('recovery.migrateBody');
    }
  };

  return (
    // Keyed: each prompt renders from its own snapshot. Unkeyed, the dialog's props read the
    // accessor after the prompt was answered and cleared, which throws ("stale value from
    // <Show>") in the middle of the store update.
    <Show when={syncMode()} keyed>
      {(prompt) => (
        <ResponsiveDialog
          size="md"
          zClass={zLayer.critical}
          // Dismissible, including the "save your code" view: the backup is not created until
          // that view is confirmed (see createBackupWithPrompt), so closing it changes
          // nothing and is always safe. Trapping the user in a modal they cannot answer
          // right now would be the worse failure.
          onClose={() => cancelRecoveryPrompt('dismissed')}
          closeButton
          // The setup flow draws its own heading per step (labelledBy points at it).
          title={prompt.kind === 'setupIntro' ? undefined : title()}
          labelledBy={prompt.kind === 'setupIntro' ? 'e2ee-setup-title' : undefined}
          description={prompt.kind === 'setupIntro' ? undefined : description()}
          icon={prompt.kind === 'setupIntro' ? undefined : 'fa-solid fa-key'}
        >
          <Switch>
            <Match when={prompt.kind === 'showCode'}>
              <ShowCodeView code={prompt.code ?? ''} />
            </Match>
            <Match when={prompt.kind === 'enterCode'}>
              <EnterCodeView
                error={recoveryPrompt.lastSubmitError ?? undefined}
                withPassphrase={prompt.withPassphrase}
                mode={prompt.withPassphrase ? mode() : 'code'}
                onMode={setMode}
              />
            </Match>
            <Match when={prompt.kind === 'setupIntro'}>
              <SetupIntroView startAtChoice={prompt.startAtChoice === true} />
            </Match>
            <Match when={prompt.kind === 'choosePassphrase'}>
              <PassphraseForm
                onDone={(p) => submitRecoveryPrompt(p)}
                onBack={() => cancelRecoveryPrompt('dismissed')}
                backLabel={t('common.cancel')}
                submitLabel={t('recovery.savePassphrase')}
              />
            </Match>
            <Match when={prompt.kind === 'enterLegacyPin'}>
              <EnterPinView error={recoveryPrompt.lastSubmitError ?? undefined} />
            </Match>
          </Switch>
        </ResponsiveDialog>
      )}
    </Show>
  );
};
