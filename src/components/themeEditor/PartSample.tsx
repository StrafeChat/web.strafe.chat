import type { Component, JSX } from 'solid-js';
import { Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { Icon } from '../ui/Icon';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Tabs } from '../ui/Tabs';
import { Toggle } from '../ui/Toggle';
import { inputBaseClass } from '../ui/Input';
import { settingsRowShell } from '../settings/settingsChrome';
import {
  appCompactRow,
  appCompactRowActive,
  appCompactRowIdle,
  appDialogPanel,
  appFloatPanel,
  appFloatToolbar,
  appIdentityTag,
  appListRow,
  appListRowActive,
  appListRowIdle,
  appMenuItemDefault,
  appMenuPanel,
  appMenuPopover,
} from '../../theme/appChrome';
import type { ThemeColors } from '../../theme/themes';
import { t } from '../../i18n';
import { themeVars } from './editorUi';

const title = () => t('themeEditor.sampleTitle');
const text = () => t('themeEditor.sampleText');
const noop = () => undefined;

const Menu = () => (
  <div class={`${appMenuPanel} w-48`}>
    <div class={appMenuItemDefault}><Icon class="fa-solid fa-reply size-4" />{t('messages.actions.reply')}</div>
    <div class={appMenuItemDefault}><Icon class="fa-solid fa-copy size-4" />{t('common.copy')}</div>
  </div>
);
const Dialog = () => (
  <div class={`${appDialogPanel} space-y-2 p-4`}>
    <p class="text-base font-semibold text-foreground">{title()}</p>
    <p class="text-sm text-muted-foreground">{text()}</p>
    <div class="flex justify-end gap-2 pt-1">
      <Button size="sm" variant="outline">{t('common.cancel')}</Button>
      <Button size="sm">{t('common.save')}</Button>
    </div>
  </div>
);
const Buttons = () => (
  <div class="flex flex-wrap gap-2">
    <Button size="sm">{t('common.save')}</Button>
    <Button size="sm" variant="secondary">{t('common.done')}</Button>
    <Button size="sm" variant="outline">{t('common.cancel')}</Button>
    <Button size="sm" variant="ghost">{t('common.close')}</Button>
    <Button size="sm" variant="destructive">{t('common.delete')}</Button>
  </div>
);
const TabRow = () => (
  <Tabs size="sm" value="a" onChange={noop} items={[{ id: 'a', label: title() }, { id: 'b', label: t('common.search') }]} />
);
const Message = () => (
  <div class="app-message group relative flex gap-3 rounded-md px-2 py-1">
    <span class="app-avatar flex size-9 shrink-0 items-center justify-center rounded-full bg-popover text-sm text-foreground ring-1 ring-border/50">S</span>
    <div class="min-w-0">
      <div class="flex items-baseline gap-2">
        <span class="app-message-author text-sm font-semibold text-foreground">Strafe</span>
        <span class="app-message-time text-[11px] text-muted-foreground/75">12:30</span>
      </div>
      <div class="app-message-text text-sm leading-[1.45] text-foreground/90">
        {text()} <span class="app-mention rounded bg-primary/20 px-1 py-0.5 font-medium text-primary">@Strafe</span>{' '}
        <code class="app-inline-code rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">npm run</code>
      </div>
      <Reactions />
    </div>
  </div>
);
const Reactions = () => (
  <div class="mt-1 flex gap-1">
    <span class="app-reaction app-active flex h-6 items-center gap-1.5 rounded-reaction border border-primary/60 bg-primary/15 px-2 text-xs font-medium text-primary">👍 3</span>
    <span class="app-reaction flex h-6 items-center gap-1.5 rounded-reaction border border-border/70 bg-card/40 px-2 text-xs font-medium text-foreground">🎉 1</span>
  </div>
);
const RoomRows = () => (
  <div class="space-y-0.5">
    <div class={`${appCompactRow} ${appCompactRowActive}`}><Icon class="fa-solid fa-hashtag size-3.5" />{title()}</div>
    <div class={`${appCompactRow} ${appCompactRowIdle}`}><Icon class="fa-solid fa-hashtag size-3.5" />{title()}</div>
  </div>
);
const ListRows = () => (
  <div class="space-y-0.5">
    <div class={`${appListRow} ${appListRowActive}`}><Icon class="fa-solid fa-house size-4" />{title()}</div>
    <div class={`${appListRow} ${appListRowIdle}`}><Icon class="fa-solid fa-user-group size-4" />{title()}</div>
  </div>
);
const NavItems = () => (
  <div class="space-y-1 text-sm">
    <div class="app-settings-nav-item app-active flex items-center gap-2.5 rounded-lg bg-primary/15 px-3 py-2 font-medium text-foreground"><Icon class="fa-solid fa-palette size-4 text-primary" />{title()}</div>
    <div class="app-settings-nav-item flex items-center gap-2.5 rounded-lg px-3 py-2 text-muted-foreground hover:bg-muted/50"><Icon class="fa-solid fa-bell size-4" />{title()}</div>
  </div>
);
const Tile = () => (
  <div class="flex gap-2">
    <div class="app-voice-tile app-active flex h-20 flex-1 items-center justify-center rounded-xl bg-card ring-2 ring-inset ring-status-online"><Icon class="fa-solid fa-microphone size-5" /></div>
    <div class="app-voice-tile flex h-20 flex-1 items-center justify-center rounded-xl bg-card ring-1 ring-inset ring-border/60"><Icon class="fa-solid fa-microphone-slash size-5" /></div>
  </div>
);
const card = (cls: string) => () => (
  <div class={cls}>
    <p class="text-sm font-semibold text-foreground">{title()}</p>
    <p class="text-xs text-muted-foreground">{text()}</p>
  </div>
);

/** Stand-ins, wearing the real classes, for the parts that are often not on screen. */
const SAMPLES: Record<string, () => JSX.Element> = {
  menu: Menu,
  menuItem: Menu,
  dialog: Dialog,
  settingsWindow: card('app-settings-window rounded-3xl border border-border bg-card/70 p-4 shadow-2xl shadow-black/50'),
  settingsNav: () => <div class="app-settings-nav rounded-lg bg-card/70 p-2"><NavItems /></div>,
  settingsNavItem: NavItems,
  settingsCard: () => <div class={settingsRowShell}><p class="flex-1 text-sm text-foreground">{title()}</p><Toggle checked label={title()} onChange={noop} /></div>,
  popover: card(`${appMenuPopover} p-4`),
  floatPanel: card(`${appFloatPanel} p-4`),
  tooltip: () => <span class="app-tooltip inline-flex rounded-md border border-border bg-popover/95 px-3 py-2 text-sm font-medium text-popover-foreground shadow-2xl shadow-black/40">{title()}</span>,
  button: Buttons,
  buttonPrimary: Buttons,
  buttonSecondary: Buttons,
  buttonOutline: Buttons,
  buttonGhost: Buttons,
  buttonDanger: Buttons,
  iconButton: () => (
    <div class="flex gap-1">
      <IconButton icon="fa-solid fa-user-group" label={title()} active />
      <IconButton icon="fa-solid fa-thumbtack" label={title()} />
    </div>
  ),
  input: () => <input class={`${inputBaseClass} h-10 px-3`} value={title()} readOnly />,
  toggle: () => <div class="flex gap-3"><Toggle checked label={title()} onChange={noop} /><Toggle checked={false} label={title()} onChange={noop} /></div>,
  tabs: TabRow,
  tab: TabRow,
  message: Message,
  messageAuthor: Message,
  messageTime: Message,
  messageText: Message,
  mention: Message,
  inlineCode: Message,
  avatar: Message,
  reaction: Reactions,
  systemMessage: () => <div class="app-system-message rounded-md px-2 py-1.5 text-[13px] text-muted-foreground">{text()}</div>,
  codeBlock: () => <pre class="app-code-block message-code-block rounded-md border border-border bg-muted/50 px-3 py-2"><code class="hljs font-mono text-[0.85em]">{'const hello = "world";'}</code></pre>,
  messageReply: () => <div class="app-message-reply flex h-5 items-center gap-1.5 text-xs text-muted-foreground"><Icon class="fa-solid fa-reply -scale-x-100 size-3" /><b class="text-foreground">Strafe</b> {text()}</div>,
  messageToolbar: () => (
    <div class={`flex w-fit gap-0.5 p-0.5 ${appFloatToolbar}`}>
      <IconButton icon="fa-solid fa-reply" label={title()} />
      <IconButton icon="fa-solid fa-pen" label={title()} />
      <IconButton icon="fa-solid fa-ellipsis" label={title()} />
    </div>
  ),
  linkPreview: card('app-link-preview rounded-md border border-s-[3px] border-border/80 bg-card/80 p-3'),
  fileCard: card('app-file-card rounded-xl border border-border bg-card p-3 shadow-sm'),
  threadCard: card('app-thread-card rounded-lg border border-border/60 bg-card/40 px-2.5 py-1.5'),
  roomRow: RoomRows,
  listRow: ListRows,
  badge: () => <span class="app-badge inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive px-1.5 text-[10px] font-semibold text-destructive-foreground">4</span>,
  tag: () => <span class={`inline-flex h-[17px] items-center px-[6px] text-[10.5px] font-semibold uppercase ${appIdentityTag}`}>{t('badges.botTag')}</span>,
  unreadBanner: () => <div class="app-unread-banner rounded-b-lg bg-primary px-3 py-1 text-[13px] font-medium text-primary-foreground">{title()}</div>,
  voiceTile: Tile,
  voiceUser: () => <div class="app-voice-user flex items-center gap-2 rounded-md px-1.5 py-1 text-[13px] text-foreground hover:bg-accent/50"><Icon class="fa-solid fa-user size-4" />Strafe</div>,
};

export const hasSample = (id: string) => id in SAMPLES;

/** The part drawn in the theme being edited, inside the editor's own untouched colours. */
export const PartSample: Component<{ id: string; colors: ThemeColors }> = (props) => (
  <Show when={SAMPLES[props.id]}>
    {(sample) => (
      <div class="mb-3 overflow-hidden rounded-lg border border-border bg-background p-3" style={themeVars(props.colors)} inert aria-hidden="true">
        <Dynamic component={sample()} />
      </div>
    )}
  </Show>
);
