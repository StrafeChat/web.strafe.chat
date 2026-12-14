import type { Component } from 'solid-js';
import { createEffect, createSignal, on, onCleanup, Show } from 'solid-js';
import { ProtectedRoute } from '../components/ProtectedRoute';
import { AppShell } from '../components/layout/AppShell';
import { BootSplash } from '../components/BootSplash';
import { auth } from '../stores/auth';
import { prefetchDeferredComponents } from '../lib/deferredComponent';

/** How long the splash takes to fade once the account's data is in (BootSplash's transition). */
const SPLASH_FADE_MS = 300;

const Main: Component<{ children?: import('solid-js').JSX.Element }> = (props) => {
  // Just signed in: the shell mounts at once (so it is laid out and ready underneath), and
  // the boot splash stays over it until the first READY has filled the sidebars, then fades.
  // A page load that waited for READY in RootLayout arrives here synced and never shows it.
  const [splash, setSplash] = createSignal<'shown' | 'leaving' | 'gone'>(auth.synced ? 'gone' : 'shown');
  createEffect(
    on(
      () => auth.synced,
      (synced) => {
        if (!synced) {
          setSplash('shown');
          return;
        }
        // The app is drawn and its data is in: fetch the code for settings and other
        // on-demand screens in the background so their first open is instant.
        prefetchDeferredComponents();
        if (splash() !== 'shown') return;
        setSplash('leaving');
        const timer = window.setTimeout(() => setSplash('gone'), SPLASH_FADE_MS);
        onCleanup(() => window.clearTimeout(timer));
      },
    ),
  );

  return (
    <ProtectedRoute>
      <AppShell>{props.children}</AppShell>
      <Show when={splash() !== 'gone'}>
        <BootSplash overlay leaving={splash() === 'leaving'} />
      </Show>
    </ProtectedRoute>
  );
};

export default Main;
