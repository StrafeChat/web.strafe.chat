/* @refresh reload */
import './index.css';
import '@fortawesome/fontawesome-free/css/all.min.css';
// The interface fonts are bundled, not fetched from Google: no third party learns who opens the
// app, and no cross-origin stylesheet holds up the first paint. Each file covers only its
// unicode-range, so a browser downloads just the scripts a page actually shows.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import '@fontsource/outfit/700.css';
import '@fontsource/outfit/800.css';
import { render } from 'solid-js/web';
import { TransProvider } from '@mbarzda/solid-i18next';
import 'solid-devtools';

import App from './App';
import en from './i18n/locales/en';
import { SUPPORTED_LOCALES, applyDocumentLangDir, getInitialLanguage } from './i18n/config';
import { bindI18nReactivity, loadLocale } from './i18n/t';
import { isDesktop } from './desktop/env';
import { restoreDesktopSession } from './desktop/accounts';
import { installOverlayScrollbars } from './lib/overlayScrollbars';
import { installLongPressContextMenu, installVisualViewportSizing, preventIOSFocusZoom } from './lib/touchInput';

const root = document.getElementById('root');

if (import.meta.env.DEV && !(root instanceof HTMLElement)) {
  throw new Error(
    'Root element not found. Did you forget to add it to your index.html? Or maybe the id attribute got misspelled?',
  );
}

const initialLng = getInitialLanguage();
applyDocumentLangDir(initialLng);
bindI18nReactivity();
installOverlayScrollbars();
preventIOSFocusZoom();
installLongPressContextMenu();
installVisualViewportSizing();

const i18nResources: Record<string, { translation: Record<string, unknown> }> = {
  en: { translation: en },
};

function start() {
  render(
    () => (
      <TransProvider
        lng={initialLng}
        options={{
          resources: i18nResources,
          fallbackLng: 'en',
          supportedLngs: Array.from(SUPPORTED_LOCALES),
          interpolation: { escapeValue: false },
        }}
      >
        <App />
      </TransProvider>
    ),
    root!,
  );
  dismissStaticSplash();
  // Load non-English active locale lazily so the other 5 locale files stay out of the main bundle.
  if (initialLng !== 'en') {
    void loadLocale(initialLng).then(() => {
      void import('i18next').then(({ default: i18next }) => i18next.changeLanguage(initialLng));
    });
  }
}

/** Fade out index.html's splash once the app has rendered, which is its own copy of the splash
 * (BootSplash) or the page itself - so nothing flashes in between. */
function dismissStaticSplash() {
  const el = document.getElementById('boot-splash');
  if (!el) return;
  // A timeout, not requestAnimationFrame: a tab opened in the background runs no frames, and
  // the splash would still be covering the page when it is first shown.
  window.setTimeout(() => {
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 250);
  }, 0);
}

// The desktop app first puts back a session its storage lost (desktop/accounts.ts); the
// browser starts at once.
if (isDesktop()) void restoreDesktopSession().finally(start);
else start();

// Deploy resilience (production only; tree-shaken out of dev).
if (import.meta.env.PROD) {
  // Service worker: kept only so the app stays installable - it caches no app code (see
  // public/sw.js), which is what stops a new deploy from breaking the client until site data
  // is cleared. When a new deploy activates a new worker and claims this page, reload once so
  // the tab runs the fresh build (guarded so a first install doesn't reload and it can't loop).
  // Not in the desktop app: it is installed already, and updates come through the shell.
  if ('serviceWorker' in navigator && !isDesktop()) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
    });
  }

  // A chunk that failed to load is almost always a stale tab whose code-split chunk a new
  // deploy replaced; reload once (rate-limited so it can't loop) to pick up the current build.
  // Only that, though: Vite reports every failed dynamic import here, including a library's
  // own optional one it catches itself (@mbarzda/solid-i18next probing for html-parse-string,
  // which we do not install) - and reloading for that cost every fresh page, and every start
  // of the desktop app, a second load.
  const CHUNK_LOAD_FAILED = /dynamically imported module|importing a module script failed|unable to preload css/i;
  window.addEventListener('vite:preloadError', (event: Event) => {
    const payload = (event as Event & { payload?: unknown }).payload;
    const message = payload instanceof Error ? payload.message : String(payload ?? '');
    if (!CHUNK_LOAD_FAILED.test(message)) return;
    let last = 0;
    try {
      last = Number(sessionStorage.getItem('sw-preload-reload-at') || 0);
    } catch {
      /* private mode */
    }
    if (Date.now() - last > 10000) {
      try {
        sessionStorage.setItem('sw-preload-reload-at', String(Date.now()));
      } catch {
        /* private mode */
      }
      window.location.reload();
    }
  });
}
