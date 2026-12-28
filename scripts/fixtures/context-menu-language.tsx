import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { MemoryRouter, Route } from '@solidjs/router';
import { TransProvider } from '@mbarzda/solid-i18next';
import Login from '../../src/pages/Login';
import { ContextMenu } from '../../src/components/ContextMenu';
import { showContextMenu, showMenuAt, updateMenuItems, type ContextMenuItem } from '../../src/stores/contextMenu';
import { bindI18nReactivity } from '../../src/i18n/t';
import en from '../../src/i18n/locales/en';

bindI18nReactivity();
function Fixture() {
  let trigger!: HTMLButtonElement;
  const [picked, setPicked] = createSignal('');
  let checked = false;
  const items = (): ContextMenuItem[] => [
    { label: 'Unavailable', disabled: true, onClick: () => setPicked('error') },
    { label: 'First', onClick: () => setPicked('First') },
    { label: 'Unavailable submenu', disabled: true, onClick: () => {}, submenu: [{label: 'Hidden', onClick: () => {}}] },
    { label: 'More', onClick: () => {}, submenu: [
      { label: 'Skipped', disabled: true, onClick: () => {} },
      { label: 'Child', onClick: () => setPicked('Child') },
      { label: 'Other child', onClick: () => setPicked('Other child') },
    ] },
    { label: 'Toggle', checked, keepOpen: true, onClick: () => {
      checked = !checked;
      updateMenuItems(trigger, items());
    } },
    { label: 'Last', onClick: () => setPicked('Last') },
  ];
  return <>
    <button id="before">Before</button>
    <button ref={trigger} id="open" onClick={() => showMenuAt(trigger, items(), { label: 'Actions' })}
      onContextMenu={e => showContextMenu(e, items())}>Open</button>
    <button id="after">After</button>
    <button id="empty" onClick={e => showMenuAt(e.currentTarget, [items()[0]])}>Disabled actions</button>
    <output>{picked()}</output>
    <ContextMenu />
    <Login />
  </>;
}
render(() => (
  <TransProvider lng="en" options={{ resources: { en: { translation: en } }, fallbackLng: 'en', interpolation: { escapeValue: false } }}>
    <MemoryRouter><Route path="/" component={Fixture} /></MemoryRouter>
  </TransProvider>
), document.getElementById('root')!);
