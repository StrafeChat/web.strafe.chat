/**
 * App chrome: solid, theme-derived shell surfaces; glass is reserved for overlays.
 */

import { authGlassSurface, authGlassTint } from '../components/auth/authLayout';

/*
 * The `app-*` classes in this file and in the components are public: themes style them, the
 * theme editor's picker finds parts by them (theme/parts.ts), and they are documented in
 * docs/pages/09-themes.md. Renaming one breaks people's saved themes. `app-active` on the same
 * element marks the selected / switched-on state.
 */

/** Main shell: transparent so the fixed AppBackground layer shows through */
export const appShellCanvas = 'relative z-10 min-h-0 bg-transparent text-foreground';

/** Narrow server / home rail (~72px) */
export const appSpaceRail = 'app-space-rail';

/** DM list, space channel list (~240px) */
export const appChannelRail = 'app-room-rail border-e border-border/50 md:border-s';

/** Right activity column */
export const appActivityRail = 'app-side-panel bg-card border-s border-border/50';

/** Sticky title row (Home, room header, sidebar h-12) */
export const appHeaderBar = 'app-header-bar border-b border-border/50';

/** One uninterrupted surface from the native title bar down the space rail. */
export const appTitleBar = 'app-title-bar';

/** The title row at the top of every page / column: h-12, and on a phone a thumb-sized h-14
 * that also clears the status bar of an installed app. Add `gap-*` / `justify-*` as needed. */
export const appPageHeader = `flex h-12 shrink-0 items-center px-4 max-md:h-[calc(3.5rem+env(safe-area-inset-top))] max-md:pt-[env(safe-area-inset-top)] ${appHeaderBar}`;
/** Quiet metadata beside a room name; interactive variants reveal detail on hover/focus. */
export const appHeaderIndicator =
  'inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-muted-foreground';
export const appHeaderIndicatorButton =
  `${appHeaderIndicator} max-md:size-11 max-md:p-0 transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent/60 aria-expanded:text-foreground`;

/** The h1 inside appPageHeader. */
export const appPageTitle = 'app-page-title text-base font-semibold text-foreground';

/** In-content strips (search, sub-toolbars) */
export const appContentBand = `${authGlassTint} border-b border-border/80`;

/**
 * Stacking tiers. Every fixed / portaled layer picks one of these so nesting stays
 * predictable: a dialog raised from inside a modal lands on a higher tier than the modal,
 * and popovers (menus, tooltips) sit above every modal because they open from inside them.
 */
export const zLayer = {
  /** Root-page scrollbar; other thumbs stay inside their scroller's stacking context. */
  scrollbar: 'z-20',
  /** In-page drawers (mobile members panel, channel drawer). */
  drawer: 'z-40',
  /** Settings shells and standard dialogs opened from the page. */
  modal: 'z-[200]',
  /** Dialogs opened from inside another modal (theme editor, safety number, external link). */
  modalStacked: 'z-[220]',
  /** Confirm prompts - may be raised from any modal or stacked dialog. */
  confirm: 'z-[240]',
  /** Attachment lightbox. */
  lightbox: 'z-[260]',
  /** Context menus, tooltips, popovers, dropdowns. */
  popover: 'z-[300]',
  menu: 'z-[310]',
  /** Recovery PIN / environment errors - above everything. */
  critical: 'z-[400]',
  /** The theme editor's highlight boxes and its panel: over everything it can restyle, and
   * under the desktop title bar (500). */
  themeHighlight: 'z-[440]',
  themeEditor: 'z-[450]',
  /** Popovers opened from the theme editor. */
  themeEditorPopover: 'z-[460]',
} as const;

/** Modal overlays */
export const appModalBackdrop = 'app-dialog-backdrop bg-black/60 backdrop-blur-sm';

/** Large modals (settings) — full auth glass */
export const appModalPanel = `app-settings-window ${authGlassSurface}`;

/** Standard dialogs (create space, confirm, etc.) */
export const appDialogPanel = `app-dialog ${authGlassSurface}`;

/**
 * Bottom sheet on small screens, centered dialog from md+.
 * Compose with a `zLayer` tier on the same element.
 */
export const appResponsiveDialogOverlay = `${appModalBackdrop} fixed inset-0 flex items-end justify-center p-0 md:items-center md:justify-center md:p-4`;

const appResponsiveDialogGlass =
  'border border-border bg-card/70 backdrop-blur-xl shadow-2xl shadow-black/50';

/** Panel shell of every ResponsiveDialog: sheet on phones, centered rounded card from md+. Width comes from `appResponsiveDialogWidth`. */
export const appResponsiveDialogPanel =
  'app-dialog relative flex w-full max-w-full min-h-0 max-h-[min(92dvh,42rem)] flex-col overflow-hidden rounded-t-3xl border-x border-t border-border border-b-0 md:max-h-[85vh] md:rounded-3xl md:border md:border-border ' +
  appResponsiveDialogGlass;

export const appResponsiveDialogWidth = {
  sm: 'md:max-w-sm',
  md: 'md:max-w-md',
  lg: 'md:max-w-lg',
  xl: 'md:max-w-2xl',
} as const;

/** Inner padding of a padded dialog body. The bottom clears the home indicator on phones. */
export const appResponsiveDialogPadding =
  'px-6 pt-5 pb-[max(1.75rem,calc(env(safe-area-inset-bottom)+1.25rem))] md:pt-6 md:pb-7';

/** Card-style popovers (user area card, profile card) */
export const appMenuPopover =
  'app-popover rounded-3xl border border-border bg-popover/90 backdrop-blur-xl shadow-2xl shadow-black/40';

/**
 * List menus (context menu, header dropdowns, @mention autocomplete). Padded so the
 * rounded item rows nest inside the panel corners instead of clipping against them.
 */
export const appMenuPanel =
  'app-menu rounded-2xl border border-border bg-popover/90 p-1.5 backdrop-blur-xl shadow-2xl shadow-black/40';

/** One row inside appMenuPanel. Compose with a tone below. */
export const appMenuItem =
  'app-menu-item flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-sm transition-colors';
export const appMenuItemDefault = `${appMenuItem} text-foreground hover:bg-accent/70`;
export const appMenuItemDanger = `${appMenuItem} text-destructive hover:bg-destructive/10`;
export const appMenuItemDisabled = `${appMenuItem} cursor-not-allowed text-muted-foreground/50`;
/** Native range track/thumbnail; a rounded outer focus halo, not the rectangular action-row outline.
 * Keep the real outline (not only a box shadow), including in forced-colors mode. */
export const appMenuRange =
  'mt-1.5 block h-4 w-full cursor-pointer rounded-full accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-40';
export const appMenuSeparator = 'mx-1 my-1 h-px shrink-0 bg-border/70';
/** Explicit SVG sizes keep menu glyphs legible beside row text, especially in sheets. */
export const appMenuIcon = 'size-5 shrink-0 max-md:size-6';
/** Secondary check marks and submenu arrows share a smaller, still legible size. */
export const appMenuIndicator = 'size-4 shrink-0 max-md:size-[18px]';
/** A small heading over a run of menu rows. */
export const appMenuLabel = 'px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground';

/** Small uppercase group label: sidebar sections, member buckets, settings sections. */
export const appSectionLabel = 'app-section-label text-[11px] font-semibold uppercase tracking-wider text-muted-foreground';

/** The `@name` handle under a display name, everywhere one is shown. */
export const appNameTagLine =
  'text-xs font-normal text-muted-foreground transition-colors hover:text-foreground';

/** Interactive list rows (sidebar nav, conversations, members). Compose with a state below.
 * Vertical padding is driven by the UI-density appearance setting (--density-row-py). */
export const appListRow =
  'app-list-row flex w-full min-w-0 items-center gap-3 rounded-lg px-2 py-[var(--density-row-py)] text-start transition-colors';
export const appListRowIdle = 'text-foreground hover:bg-accent hover:text-accent-foreground';
export const appListRowActive = 'app-active bg-primary/15 text-foreground ring-1 ring-inset ring-primary/20';

/** Compact rows (channel list, section headers) - a little tighter than appListRow.
 * Vertical padding is driven by the UI-density appearance setting (--density-compact-py). */
export const appCompactRow =
  'app-room-row flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-[var(--density-compact-py)] text-start text-sm transition-colors';
export const appCompactRowIdle = 'text-muted-foreground hover:bg-accent/50 hover:text-foreground';
export const appCompactRowActive = 'app-active bg-primary/15 text-foreground ring-1 ring-inset ring-primary/20';

/** Dialog footer row: actions right-aligned on every dialog. */
export const appDialogActions = 'flex justify-end gap-2 pt-2';

/** Dialog title / description pair used by every ResponsiveDialog. */
export const appDialogTitle = 'text-lg font-semibold leading-snug text-foreground';
export const appDialogDescription = 'text-sm text-muted-foreground';

/** Icon chip beside a dialog title. Compose with a tone below. */
export const appDialogIconChip = 'flex shrink-0 items-center justify-center rounded-full';
export const appDialogIconTone = {
  default: 'bg-primary/15 text-primary',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-destructive/15 text-destructive',
} as const;

/** Data tables (members, invites, bans). Wrap in `appTableFrame` so wide tables scroll. */
export const appTableFrame = 'overflow-x-auto rounded-xl border border-border/70 bg-card/10';
export const appTable = 'w-full min-w-[40rem] border-separate border-spacing-0 text-sm';
export const appTableHeadCell =
  'sticky top-0 z-[1] border-b border-border/70 bg-card/80 px-3 py-2 text-start text-[11px] font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur';
export const appTableCell = 'border-b border-border/50 px-3 py-2.5 align-middle';
export const appTableRow = 'transition-colors hover:bg-muted/20';

/** Empty-state block (no friends, no results, no pins…): dashed frame, centered copy. */
export const appEmptyState =
  'flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-8 text-center';
export const appEmptyStateIcon = 'text-2xl text-muted-foreground/60';
export const appEmptyStateTitle = 'text-sm font-medium text-foreground';
export const appEmptyStateBody = 'text-xs text-muted-foreground';

/** Bottom dock in sidebars (user area) */
export const appUserDock = `app-user-dock ${authGlassTint} border-t border-border`;

/** Settings modal sidebar (borders are applied per-breakpoint by SettingsNav) */
export const appSettingsSidebar = `app-settings-nav ${authGlassTint}`;

/** Floating compact panels (pinned messages) */
export const appFloatPanel =
  'app-float-panel rounded-3xl border border-border bg-card/70 backdrop-blur-xl shadow-lg shadow-black/30';

/** Small hover toolbars (message actions) - tighter radius so icon buttons nest cleanly. */
export const appFloatToolbar =
  'app-message-toolbar rounded-xl border border-border bg-card/85 backdrop-blur-xl shadow-lg shadow-black/30';

/**
 * The composer floats over the end of the message list instead of sitting below it: the
 * space around it is clear (no tint, no blur), so messages scroll visibly underneath and
 * past it, and only the input itself is a raised, lightly frosted card.
 *
 * Height is not fixed (the box grows with the draft, attachments and the reply strip), so
 * the dock reports its measured height as `--composer-height` and the list pads itself by
 * that much - see RoomComposerDock. The dock lets clicks through everywhere but the
 * composer's own controls, so the messages showing around it stay clickable.
 */
// Phones keep the dock in flex flow, reserving its full height below the scroll area.
export const appComposerDock = 'pointer-events-none absolute inset-x-0 bottom-0 z-20 max-md:relative max-md:shrink-0 max-md:border-t max-md:border-border/60 max-md:bg-background max-md:pb-[var(--composer-safe-bottom)]';
/** The composer's raised card. Its fill is slightly see-through and blurred (the field's
 * own fill and `appComposerStrip`), so messages scrolling under it show as a soft smear
 * while what you type keeps its contrast. */
export const appComposerCard =
  'rounded-lg shadow-[0_10px_30px_-8px_rgb(0_0_0/0.5),0_2px_6px_-2px_rgb(0_0_0/0.25)]';
/** Fill for strips stacked on the composer card (attachments, reply, notices): the card's
 * tint, a shade toward muted, slightly see-through and blurred like the field. */
export const appComposerStrip =
  'app-composer-strip bg-[color-mix(in_srgb,var(--color-muted)_45%,color-mix(in_srgb,var(--color-card)_80%,transparent))] backdrop-blur-md';

/** Theme-aware identity labels for bots, webhooks, bridges and followed announcements. */
export const appIdentityTag = 'app-tag rounded-[4px] bg-primary/15 text-primary ring-1 ring-inset ring-primary/25';
