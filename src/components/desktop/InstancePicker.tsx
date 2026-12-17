import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createEffect, createSignal, on, onCleanup, onMount, Show } from 'solid-js';
import { fieldLabelClass, inputBaseClass, inputErrorClass } from '../ui/Input';
import { InstanceResolveError, resolveInstance, type InstanceResolveCode, type ResolvedInstance } from '../../desktop/instance';
import { setDesktopInstance, type DesktopInstance } from '../../desktop/instanceOverride';
import { chosenInstance, chooseInstance, type InstanceAddress } from '../../lib/instanceChoice';
import { desktopAccountsLoaded, lastDesktopInstance } from '../../desktop/accounts';
import { loadInstanceInfo, resetInstanceInfo } from '../../stores/instance';
import { t } from '../../i18n';

type Status = 'idle' | 'resolving' | 'ok' | 'error';

const DEBOUNCE_MS = 700;

/**
 * The instance to switch to, without the lookup's extras (its version). The web origin goes
 * along when the lookup found one: invite and room links copied in the app are built on it,
 * and without it they fall back to a guess from the API address, which is wrong wherever the
 * API lives on a host of its own.
 */
function instanceToSave(inst: DesktopInstance): InstanceAddress {
  return {
    domain: inst.domain,
    apiUrl: inst.apiUrl,
    stargateUrl: inst.stargateUrl,
    ...(inst.webOrigin ? { webOrigin: inst.webOrigin } : {}),
  };
}

/**
 * Which instance the page is talking to. The desktop app is one build for every instance
 * and has to ask; so does a browser build served from a static host (Vercel, Netlify, a
 * folder on a web server) that is not proxying an instance. A browser served by an instance
 * already knows (config.js), and never shows this.
 *
 * The address is looked up as you type (debounced), and the form stays disabled until an
 * instance has answered, so a typo cannot send a password to the wrong place. The lookup is
 * the same for both shells: `.well-known/strafe`, then the standard `<host>/api` layout.
 *
 * With nothing saved yet, a browser tries the page's own host first - the right answer
 * whenever the static host proxies /api to the instance, and harmless otherwise (a failed
 * probe just shows the hint). A `?instance=` from a shared link is tried before that.
 */
export const InstancePicker: Component<{
  disabled?: boolean;
  onReady: (ready: boolean) => void;
  /** 'desktop' (the default) keeps the answer where the desktop shell reads it; 'web'
   * keeps it for this origin in the browser (lib/instanceChoice). */
  variant?: 'desktop' | 'web';
  /** A host or address to try first, e.g. `?instance=` from a shared link. */
  initialDomain?: string;
}> = (props) => {
  const web = () => props.variant === 'web';
  const saved = () => (web() ? chosenInstance() : lastDesktopInstance());
  const [value, setValue] = createSignal(saved()?.domain ?? props.initialDomain?.trim() ?? '');
  const [status, setStatus] = createSignal<Status>(saved() ? 'ok' : 'idle');
  const [resolved, setResolved] = createSignal<ResolvedInstance | null>(saved());
  const [errorCode, setErrorCode] = createSignal<InstanceResolveCode>('unreachable');
  let timer: number | undefined;
  let inflight: AbortController | undefined;

  onMount(() => {
    props.onReady(status() === 'ok');
    if (saved()) return;
    const linked = props.initialDomain?.trim();
    if (linked) void resolveNow(linked, true);
    else if (web()) void resolveNow(window.location.host, false);
  });

  // The desktop account file is read after the page is up. Once it is, an empty field takes
  // the instance of the most recent account - the way a browser is already "on" its
  // instance - so a cold start lands with the right one chosen and the form ready. A web
  // build has no account file; its saved choice was already read synchronously.
  createEffect(
    on(desktopAccountsLoaded, (loaded) => {
      if (web() || !loaded || value().trim() || status() !== 'idle') return;
      const inst = lastDesktopInstance();
      if (!inst) return;
      setValue(inst.domain);
      setResolved(inst);
      setStatus('ok');
      setDesktopInstance(instanceToSave(inst));
      resetInstanceInfo();
      void loadInstanceInfo();
      props.onReady(true);
    }),
  );

  onCleanup(() => {
    inflight?.abort();
    if (timer) window.clearTimeout(timer);
  });

  /**
   * Look up `raw`. `report` is false for the silent guess at the page's own host: nobody
   * typed it, so a failure is not an error to show - the field simply stays ready for an
   * address with the hint under it. A typed or linked address reports why it failed.
   */
  async function resolveNow(raw: string, report = true) {
    if (timer) window.clearTimeout(timer);
    inflight?.abort();
    const input = raw.trim();
    if (!input) {
      setStatus('idle');
      setResolved(null);
      props.onReady(false);
      return;
    }
    const mine = new AbortController();
    inflight = mine;
    // The silent guess at the page's own host keeps the hint while it runs: naming a host
    // nobody typed ("Looking up my-static-host.vercel.app…") would just confuse.
    if (report) {
      setStatus('resolving');
      props.onReady(false);
    }
    try {
      const inst = await resolveInstance(input, mine.signal);
      if (mine.signal.aborted) return;
      setValue(inst.domain);
      setResolved(inst);
      setStatus('ok');
      if (web()) chooseInstance(instanceToSave(inst));
      else setDesktopInstance(instanceToSave(inst));
      // The captcha, invite and email settings the forms adapt to belong to this instance.
      resetInstanceInfo();
      void loadInstanceInfo();
      props.onReady(true);
    } catch (e) {
      if (mine.signal.aborted) return;
      if (!report) {
        setStatus('idle');
        props.onReady(false);
        return;
      }
      setErrorCode(e instanceof InstanceResolveError ? e.code : 'unreachable');
      setStatus('error');
      props.onReady(false);
    }
  }

  function onInput(next: string) {
    setValue(next);
    setStatus('idle');
    props.onReady(false);
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => void resolveNow(value()), DEBOUNCE_MS);
  }

  const host = () => value().trim().replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '');
  const message = () => {
    switch (status()) {
      case 'resolving':
        return t('desktop.instance.resolving', { host: host() });
      case 'ok': {
        const r = resolved();
        return r?.version
          ? t('desktop.instance.connectedVersion', { host: r.domain, version: r.version })
          : t('desktop.instance.connected', { host: r?.domain ?? host() });
      }
      case 'error':
        return errorCode() === 'invalid'
          ? t('desktop.instance.errorInvalid')
          : errorCode() === 'not_strafe'
            ? t('desktop.instance.errorNotStrafe', { host: host() })
            : t('desktop.instance.errorUnreachable', { host: host() });
      default:
        return t('desktop.instance.hint');
    }
  };

  return (
    <div class="w-full space-y-1.5">
      <label for="instance-input" class={fieldLabelClass}>
        {t('desktop.instance.label')}
      </label>
      <div class="relative">
        <Icon
          class="fa-solid fa-globe pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
          aria-hidden="true"
        />
        <input
          id="instance-input"
          type="text"
          inputmode="url"
          autocomplete="off"
          autocapitalize="none"
          spellcheck={false}
          dir="ltr"
          class={`${inputBaseClass} h-10 min-h-10 ps-9 pe-9 py-2 ${status() === 'error' ? inputErrorClass : ''}`}
          placeholder={t('desktop.instance.placeholder')}
          value={value()}
          disabled={props.disabled}
          onInput={(e) => onInput(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void resolveNow(value());
            }
          }}
          onBlur={() => {
            if (status() === 'idle' && value().trim()) void resolveNow(value());
          }}
        />
        <span class="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-sm" aria-hidden="true">
          <Show when={status() === 'resolving'}>
            <Icon class="fa-solid fa-arrows-rotate animate-spin text-muted-foreground" />
          </Show>
          <Show when={status() === 'ok'}>
            <Icon class="fa-solid fa-circle-check text-primary" />
          </Show>
          <Show when={status() === 'error'}>
            <Icon class="fa-solid fa-circle-exclamation text-destructive" />
          </Show>
        </span>
      </div>
      <p class={`text-xs ${status() === 'error' ? 'text-destructive' : 'text-muted-foreground'}`} role={status() === 'error' ? 'alert' : 'status'}>
        {message()}
      </p>
    </div>
  );
};
