---
title: Themes
description: The theme file format (one CSS file with a header and colour variables), what theme CSS may and may not do, and the endpoints behind the Themes tab on Discover.
---

# Themes

A Strafe theme is a set of colours plus, optionally, CSS of its own. People make them in **Settings → Appearance**, export them as a single CSS file, import any such file back, and share them with everyone on their instance through the **Themes** tab on Discover. This page describes that file and the API behind the tab.

## The theme file

Every theme exports as one plain CSS file. Pasted into the Custom CSS box it styles the app as it is; imported as a theme it is read back into its parts.

```css
/*! strafe-theme
 name: Sunset Drive
 appearance: dark
 author: someone
*/
:root {
  color-scheme: dark;
  --color-background: #1f1320;
  --color-foreground: #fbeee6;
  --color-primary: #ff7a59;
  /* ...one declaration per colour token... */
}

/* Anything else is the theme's own CSS. */
:root { --radius-lg: 4px; }
html[data-theme="dark"] body { background-image: linear-gradient(180deg, rgba(255,122,89,.06), transparent 40%); }
```

- **Header.** A comment starting `/*! strafe-theme` with `name`, `appearance` (`dark` or `light`) and an optional `author`, one per line.
- **Colours.** The first `:root` block's colour-token declarations (below), as `#rrggbb` or `#rgb`, become the theme's colours. A token the file leaves out falls back to the built-in theme of the same mode. Any other declaration in that block stays part of the theme's CSS.
- **CSS.** Everything else. It is applied after the colours and before the person's own Custom CSS, so it can build on the tokens and the person can still override it.

The older JSON export (`{"name", "appearance", "colors", "css"}`) still imports.

### Colour tokens

| Variable | Used for |
| --- | --- |
| `--color-background` | Page canvas behind everything |
| `--color-card`, `--color-card-foreground` | Sidebars, headers, dialogs and their text |
| `--color-popover`, `--color-popover-foreground` | Menus and profile cards |
| `--color-muted`, `--color-muted-foreground` | Subtle fills; timestamps, labels, message bodies |
| `--color-secondary`, `--color-secondary-foreground` | Secondary buttons |
| `--color-accent`, `--color-accent-foreground` | Hovered rows and buttons |
| `--color-foreground` | Primary text |
| `--color-primary`, `--color-primary-hover`, `--color-primary-foreground` | Brand buttons, links, mentions |
| `--color-ring` | Keyboard focus outline |
| `--color-border`, `--color-input` | Dividers, text-field outlines |
| `--color-destructive`, `--color-destructive-foreground` | Delete, errors, mention badges |
| `--color-warning` | Unencrypted labels and cautions |
| `--color-status-online`, `--color-status-idle`, `--color-status-dnd` | Presence dots |

A theme's CSS can also set `--radius-sm` … `--radius-3xl`, `--font-sans`, `--font-brand` and `--space-message-group`, and key styles on `html[data-theme="dark"|"light"]`, `html[data-density="compact"|"spacious"]`, `html.reduce-motion` and `html.no-glass`.

### Parts of the app

The parts a person can see each have a class that stays the same between updates, so a theme can restyle one without depending on markup. The theme editor (**Settings → Appearance**, then create or edit a theme) points them out on screen and writes this CSS for you:

```css
/*! strafe-parts */
:root .app-message:hover {
  background: color-mix(in srgb, var(--color-primary) 12%, transparent);
}
:root .app-composer {
  border-radius: 24px;
}
/*! /strafe-parts */
```

Everything between the two marker comments is what the editor's controls read back. A rule there that is not one part's selector as listed below, or that holds something other than declarations, is kept but moves to the theme's own CSS the next time the editor opens it. Write your own rules after the block.

`:root` in front of the class puts a rule above the app's own without `!important`. The states are `:hover`, `:focus-within`, `.app-active` (selected, switched on, or speaking) and `.app-mentioned` (a message that mentions you).

**Whole app**

| Selector | Part | States |
| --- | --- | --- |
| `body` | Text everywhere |  |
| `.app-backdrop` | Sign-in backdrop |  |
| `.app-shell` | App background |  |
| `.app-title-bar` | Desktop title bar |  |
| `.overlay-scrollbar-thumb` | Scrollbar | `:hover` |
| `.app-avatar` | Avatar | `:hover` |
| `.app-badge` | Unread badge |  |
| `.app-tag` | BOT and other tags |  |
| `.app-section-label` | Section heading |  |

**Navigation**

| Selector | Part | States |
| --- | --- | --- |
| `.app-space-rail` | Spaces bar |  |
| `.app-rail-button` | Spaces bar button | `:hover`, `.app-active` |
| `.app-space-icon` | Space icon | `:hover`, `.app-active` |
| `.app-space-folder` | Space folder | `:hover` |
| `.app-space-indicator` | Space marker |  |
| `.app-room-rail` | Rooms list |  |
| `.app-list-row` | Private message row | `:hover`, `.app-active` |
| `.app-room-row` | Room row | `:hover`, `.app-active` |
| `.app-unread-dot` | Unread marker |  |
| `.app-user-dock` | Your user area |  |
| `.app-space-header` | Space header |  |
| `.app-tab-bar` | Phone tab bar |  |

**Conversation**

| Selector | Part | States |
| --- | --- | --- |
| `.app-conversation` | Conversation area |  |
| `.app-header-bar` | Header bar |  |
| `.app-page-title` | Room name |  |
| `.app-room-topic` | Room topic |  |
| `.app-unread-banner` | New messages banner |  |
| `.app-typing` | Typing indicator |  |

**Messages**

| Selector | Part | States |
| --- | --- | --- |
| `.app-message-list` | Message list |  |
| `.app-date-divider` | Date divider |  |
| `.app-date-divider > div` | Date divider line |  |
| `.app-date-divider > span` | Date divider text |  |
| `.app-new-divider > div` | New messages line |  |
| `.app-new-divider > span` | New messages text |  |
| `.app-message` | Message | `:hover`, `.app-mentioned` |
| `.app-system-message` | System message | `:hover` |
| `.app-message-author` | Sender name | `:hover` |
| `.app-message-time` | Time |  |
| `.app-message-text` | Message text |  |
| `.app-message-reply` | Reply line | `:hover` |
| `.app-mention` | Mention | `:hover` |
| `.app-inline-code` | Inline code |  |
| `.app-code-block` | Code block |  |
| `.app-media` | Picture or GIF | `:hover` |
| `.app-file-card` | File | `:hover` |
| `.app-link-preview` | Link preview and embed | `:hover` |
| `.app-thread-card` | Thread card | `:hover` |
| `.app-reaction` | Reaction | `:hover`, `.app-active` |
| `.app-message-toolbar` | Message toolbar |  |

**Message box**

| Selector | Part | States |
| --- | --- | --- |
| `.app-composer` | Message box |  |
| `.app-composer-strip` | Reply and file strip |  |
| `.app-composer-box .app-icon-button` | Message box button | `:hover`, `.app-active` |

**Panels and menus**

| Selector | Part | States |
| --- | --- | --- |
| `.app-side-panel` | Members and search panel |  |
| `.app-member-row` | Member row | `:hover` |
| `.app-member-status` | Member status |  |
| `.app-float-panel` | Pins and threads panel |  |
| `.app-popover` | Profile card |  |
| `.app-menu` | Menu |  |
| `.app-menu-item` | Menu item | `:hover` |
| `.app-tooltip` | Tooltip |  |
| `.app-dialog-backdrop` | Behind dialogs |  |
| `.app-dialog` | Dialog |  |
| `.app-settings-window` | Settings window |  |
| `.app-settings-nav` | Settings sidebar |  |
| `.app-settings-nav-item` | Settings sidebar item | `:hover`, `.app-active` |
| `.app-settings-card` | Settings card | `:hover` |

**Buttons and fields**

| Selector | Part | States |
| --- | --- | --- |
| `.app-button` | All buttons | `:hover` |
| `.app-button-primary` | Main button | `:hover` |
| `.app-button-secondary` | Secondary button | `:hover` |
| `.app-button-outline` | Outline button | `:hover` |
| `.app-button-ghost` | Plain button | `:hover` |
| `.app-button-destructive` | Danger button | `:hover` |
| `.app-icon-button` | Icon button | `:hover`, `.app-active` |
| `.app-input` | Text field | `:hover`, `:focus-within` |
| `.app-toggle` | Switch | `:hover`, `.app-active` |
| `.app-tabs` | Tab bar |  |
| `.app-tab` | Tab | `:hover`, `.app-active` |

**Voice**

| Selector | Part | States |
| --- | --- | --- |
| `.app-voice-dock` | Voice panel |  |
| `.app-voice-stage` | Call area |  |
| `.app-voice-tile` | Person in a call | `:hover`, `.app-active` |
| `.app-voice-user` | Person in a voice room | `:hover` |

## What theme CSS may do

A theme runs in the browser of everyone who installs it, so its CSS **may style anything but load nothing**. A `url()` on a selector that matches only when a field has some value is enough to turn CSS into a key-logger, and a web font or `@import` tells a third party who is looking. Strafe makes no third-party requests, and a theme is not a way to add one.

Refused, wherever they appear:

- `@import`, `@font-face`, `@namespace`, `@document`
- `url()` with anything but an inline image (`data:image/png`, `jpeg`, `gif`, `webp` or `avif`) or a same-document `#fragment`; `data:image/svg+xml` is refused too
- `image-set()`, `src()`, `expression()`, `-moz-binding`, `behavior`, `javascript:`

The check runs on the decoded text, after CSS escapes (`u\72l(`) and comments are undone, and is capped at 200,000 characters. The server checks every submission and the client checks again before it applies a theme. None of this applies to the personal **Custom CSS** box, which belongs to the person typing in it.

## Discover endpoints

Every theme waits for an instance administrator before it is listed; changing an approved theme's name, colours or CSS sends it back for review, while its tagline and tags can change freely.

| Method | Path | |
| --- | --- | --- |
| `GET` | `/discover/themes?q=` | Approved themes, without their CSS (`has_css` says whether there is some) |
| `GET` | `/discover/themes/:id` | One theme with its CSS: approved ones for anyone, others for their author and administrators |
| `GET` | `/discover/themes/mine` | Your submissions, with their status and the administrators' note |
| `POST` | `/discover/themes` | Submit a theme (below). `201` with the listing, status `pending` |
| `PUT` | `/discover/themes/:id` | Update your own theme |
| `DELETE` | `/discover/themes/:id` | Withdraw your own theme (administrators may remove any). `204` |

```json
{
  "name": "Sunset Drive",
  "appearance": "dark",
  "colors": { "background": "#1f1320", "primary": "#ff7a59", "statusOnline": "#7bd389" },
  "css": ":root { --radius-lg: 4px; }",
  "description": "Warm synthwave dusk with tighter corners.",
  "tags": ["dark", "warm"]
}
```

`colors` is keyed by token name (`background`, `primaryHover`, `statusOnline`, …; at most 48, each `#rrggbb`); keys are not tied to a fixed list, so newer clients can add tokens. `description` is the card's tagline (140 characters) and `tags` at most five. One account may have 25 themes submitted at a time.

Errors: `400` with `code` `theme_invalid` (name, mode or colours) or `theme_css_refused` (the CSS rule above), `403` for someone else's theme, `409` `too_many_themes`.

A listing carries the theme under `theme`:

```json
{
  "kind": "theme",
  "id": "2130171592418791424",
  "status": "approved",
  "tagline": "Warm synthwave dusk with tighter corners.",
  "tags": ["dark", "warm"],
  "theme": {
    "id": "2130171592418791424",
    "name": "Sunset Drive",
    "appearance": "dark",
    "colors": { "background": "#1f1320", "primary": "#ff7a59" },
    "has_css": true,
    "css": ":root { --radius-lg: 4px; }",
    "author": { "id": "2102223763486539776", "username": "someone", "display_name": "Someone" },
    "updated_at": "2026-12-08T05:20:00Z"
  }
}
```

Themes are local to an instance; they are not shared with federated instances. When an account is deleted, the themes it submitted go with it.
