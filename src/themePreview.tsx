/** Dev page (/theme-preview.html): the theme editor with no account or server behind it. */
import './index.css';
import { render } from 'solid-js/web';
import { TransProvider } from '@mbarzda/solid-i18next';
import { ThemeEditor } from './components/themeEditor/ThemeEditor';
import { BUILTIN_THEMES } from './theme/themes';
import { initAppearance } from './stores/appearance';
import { openThemeEditor } from './stores/themeEditor';
import en from './i18n/locales/en';
import { applyDocumentLangDir, getInitialLanguage } from './i18n/config';
import { bindI18nReactivity } from './i18n/t';

const initialLng = getInitialLanguage();
applyDocumentLangDir(initialLng);
bindI18nReactivity();
initAppearance();
openThemeEditor(BUILTIN_THEMES[0]!);

render(
  () => (
    <TransProvider
      lng={initialLng}
      options={{
        resources: { en: { translation: en } },
        fallbackLng: 'en',
        supportedLngs: ['en'],
        interpolation: { escapeValue: false },
      }}
    >
      <ThemeEditor />
    </TransProvider>
  ),
  document.getElementById('root')!
);
