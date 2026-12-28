# web.strafe.chat — AGENTS.md

`web.strafe.chat` is StrafeChat's web client, built with Solid.js. If you only have this
repo checked out, read this whole file before making changes — it's self-contained. The
full project (this repo, the Go backend, object storage, deployment) is normally
developed side by side; if you have that workspace too, its root `AGENTS.md` has the
complete picture.

## Mission — why this client exists

StrafeChat is a Discord-alternative built around: **privacy** (minimum data collection, no
trackers, no silent telemetry), **real end-to-end encryption** (an actual ratchet, not a
static key — the E2EE layer under `src/lib/e2ee` is mid-overhaul toward a real
vodozemac-based Olm/Megolm implementation), **federation** (independent instances, no
single "official" server), **self-hosting** (this client must run against any instance's
API, configured via env, not hardcoded to one deployment), and **client customization** —
this repo owns that last one directly: themes, accessibility, notifications, keybinds,
appearance are first-class settings, not afterthoughts. Don't trade any of these away for
convenience — flag the conflict instead.

## Terminology

We reuse Discord's interaction model, never its names. Use these everywhere — component
names, store fields, UI copy, i18n keys:

| Discord term | Our term |
|---|---|
| Server / Guild | **Space** |
| Channel | **Room** |
| Category | **Section** — not built yet; use this name when it is |
| DM | **PM** — sidebar label is "Private Messages" |
| Stage channel | **Stage**: speakers and an **audience** |
| AFK channel | UI copy says "inactive voice channel," not "AFK" |
| Server Widget | UI copy says "space widget" |

Never introduce "Server," "Guild," "Channel," "Category," or "DM" into user-facing copy or
new i18n keys.

## Architecture conventions — follow these, don't reinvent them

- **State**: one `createStore` per domain in `src/stores/*.ts` (`messages`, `spaces`,
  `rooms`, `customEmojis`, ...). Realtime sync goes through `onStargateEvent(...)`
  inside an `initXHandler()` function that's called once at app init (see `App.tsx` /
  `AppShell.tsx`) — don't subscribe to gateway events from inside a component.
- **API layer**: thin fetch wrappers in `src/api/*.ts` built on `api<T>()` from
  `src/api/client.ts`. A new endpoint gets a typed function here, not an inline `fetch`
  in a component.
- **Design tokens**: reuse what's in `src/theme/appChrome.ts` (`appTable*`,
  `appMenuPanel`, `appFloatToolbar`, `appDialogPanel`, `zLayer`, ...) instead of
  hand-rolling equivalent Tailwind classes — this keeps every modal, table, and popover
  visually consistent. Add a new token there if an existing one doesn't fit, rather than
  writing one-off styles in a component.
- **i18n**: all user-facing strings go through `t()` (`src/i18n`), defined in all six
  locale files under `src/i18n/locales/` (en, es, fr, de, pt-BR, ar) — never partially.
  Countable strings use the `key_one`/`key_other` suffix convention (i18next-style);
  Arabic additionally needs `key_zero/_one/_two/_few/_many/_other`. A locale-parity check
  should show zero missing keys after you're done (only the expected plural-suffix
  differences are OK as "extra").
- **Permissions**: `src/lib/spacePermissions.ts` mirrors the backend's permission
  bitmask bit-for-bit. If a permission bit is added or renamed on the backend, update
  this file in the same change so the two don't drift. Masks go past bit 31 (Manage Webhooks
  31, Masquerade 32, Manage Events 33), so every operation on one goes through `src/lib/permBits.ts` (BigInt
  underneath): never `&`, `|`, `~` or `<<` on a permission, constants are `permBit(n)`, reads
  go through `parsePerm` (the server may send a string) and writes send `toWire(mask)` strings
  (a JSON number is the server's legacy 31-bit form). `npm run check:perm-bits` enforces it.
- **A message is stored in wire syntax and written in names.** `serializeDraft` turns `@name` into
  `<@id>` when sending; editing goes through `createEditDraft` (`components/room/draftCompletion`),
  which shows the names again and keeps whatever would not come back the same as it was
  (`npm run check:edit-draft`). A field a message is written in takes its suggestions from
  `createDraftCompletion` and its colours from `DraftHighlight`, not from its own copy.
  A username is unique on one instance only: `@name` alone is the only one here, or the one of
  this instance, `@name@instance` is exactly that person, and what stays unclear mentions nobody.
  What a suggestion or picker writes goes through `draftNameFor`, so picking a row always sends
  that row, in wire syntax if its name would reach another of the same name.
- **Webhook messages** (`webhook_id` set) are not from a person: name them through
  `getMessageSenderDisplay(msg, …)` (never `getSenderDisplay(msg.sender_id)`), group them by
  `messageAuthorKey` (lib/webhookMessages), and keep their `author` out of user caches.
- **Bot commands** (`src/stores/botCommands.ts`): what may be used in a room comes from
  `GET /rooms/:id/commands` and is refetched on `SPACE_COMMANDS_UPDATE`; the client never works
  out who may use what. `RoomMessageInput` turns into `components/room/CommandForm` once a
  command is picked. An answer for one person is a `CommandReplyRow` held in memory only: never
  put it in the message store or a cache. Pages pass `commandRoomId` only for a room the person
  can post in, never an encrypted PM. In an encrypted space room `CommandForm` and `BotFormDialog`
  say that what is filled in is not encrypted, and the bot's answer carries `NotEncryptedMark`: a new
  place where someone hands a bot something, or sees its answer, must say so too. Where a remote bot runs is always shown.
- **Buttons, menus and forms of bots** (`messageList/MessageComponents`, `BotFormDialog`,
  `pressComponent` / `sendForm` in `stores/botCommands.ts`): drawn with `Index`, and a
  `MESSAGE_UPDATE` goes into the row that is there, so a bot counting presses never closes a menu
  someone has open or eats a click. Like embeds, `components` are taken only from a message read
  in the clear. A `component_token` and a form's `token` go back as they came. A form always says
  which bot gets what is written.
- **Trusting bots** (`components/BotAbout`, `lib/botPermissions`, Space settings → Bots): keep what
  the bot's instance knows apart from what its developer `says`, and never show the latter as
  checked - there is no verified badge. The install dialog and the consent page share
  `botPermissionPlan`: for a bot that is in the space already only what it holds starts ticked, and
  anything more has to be ticked by a person. A message with `MESSAGE_FLAGS.WITHHELD` is one of a
  bot this instance blocks: a placeholder, never its text. Reports of a bot name no reporter.
- **Bridged messages** (`masquerade.kind === 'bridge'`) are people on another platform posted by
  a bot: always render the platform tag (`WebhookTag`) and open `WebhookCard`, which names the
  bot one click away; never a person's profile, menu or PM. Their default avatar comes from
  `puppet_id`, and external user ids never reach the UI. What a room is bridged with lives on
  `SpaceRoom.bridges` (READY, room payloads), kept current by `BRIDGE_*` in `stores/bridges`,
  which also holds the viewer's bridge consent; the server enforces consent on the bridge's
  feed, so the client only explains it (`myBridgeConsentIn`) and never decides anything with it.
- **Space profiles** (per-space nickname, avatar, banner, About Me, bio, pronouns): a member
  row carries the global profile in the usual keys and the space one in `nick` /
  `space_*`, and nothing merges them in a store. Any surface that names or pictures a
  person inside a space resolves through `resolveProfile` / `resolveSpaceUser`
  (`src/lib/spaceProfile.ts`) instead of reading `display_name` or `avatar`; the shared
  points (`getSenderDisplay`, the popover subject builders, `voiceParticipantName`,
  mentions) already do. PMs, friends, invites, bans, the audit log's names and the admin
  pages stay global on purpose. Mentions still insert and tokenize the exact `@username` -
  a nickname is not unique and must never capture one. Nickname menus decide through
  `canEditNicknameOf`, the client copy of the server's rule.
- **Regions**: an instance with more than one region lists them (`strafe.regions`), and
  Settings → Region pins this device to one (`src/lib/regionEndpoint.ts`,
  `src/stores/region.ts`). Only requests and the gateway move: send them to
  `requestApiUrl()` / `requestStargateUrl()`. `apiUrl()` stays the instance's own address, for
  anything stored, keyed by instance or shown to people (webhook and widget links). A region that stops
  answering is suspended and the client goes back to the instance's address; writes are never
  retried there, since the first one may have gone through.
- **Voice/video**: everything goes through `src/stores/voice.ts` - components never
  touch the LiveKit `Room` directly. Voice states and calls come from the server (READY,
  `VOICE_STATE_UPDATE`, `CALL_*`, the join reply, `refreshVoiceStates`); the store only adds
  this device's connection, mic pipeline (`src/lib/voice/micPipeline.ts`), per-user volume
  and speaking flags. A snapshot of a room replaces its list and replays the events that
  landed meanwhile, never merges into it, and a left is matched by session, since a relay
  between instances can arrive after a rejoin. While in a call, LiveKit's
  `ParticipantDisconnected` takes that exact identity off the lists after a grace period (and
  fires for everyone on our own full reconnect, which must not count). Map-shaped
  store fields (`speaking`, `media`, `byRoom`) are written with `produce`/`reconcile`, never
  a plain setter (which merges and keeps stale keys - that bug shipped once). One
  48 kHz `AudioContext` per call carries both capture and playback (`webAudioMix` with
  our context); it must be created/resumed *synchronously* in the click that joins, or
  Safari keeps it suspended and the call is silent until a tap. Noise suppression is
  RNNoise in an AudioWorklet (`src/lib/voice/rnnoise.ts`, bundled WASM, runs locally);
  Opus DTX stays off (comfort-noise switching audibly pulses). Tiles get measured pixel
  sizes from `fitTiles` (a CSS aspect ratio ignored the stage height and overflowed the
  controls). In a **stage**, `inAudience()` is the line between listening and being in the
  call: no microphone is opened, nothing is published and no media key is handed out until
  the server says we are on stage, and then the key goes first. UI lives in
  `src/components/voice/`; [`docs/VOICE.md`](https://github.com/StrafeChat/deploy/blob/main/docs/VOICE.md) explains the whole
  flow.
- **Call media is E2EE.** Per-sender keys (`src/lib/e2ee/callKeys.ts`) travel Olm-encrypted
  over the to-device channel and feed LiveKit's key provider (`src/lib/voice/e2ee.ts`).
  When touching either: a peer's device list must be refreshed before encrypting or a
  member's *new* device never gets the key (the `markAllTrackedUsersAsDirty` throttle —
  this bit us once); the sender of an incoming key comes from the Olm decryption, never
  the payload; and there is no plaintext fallback, so never let a join proceed when
  encryption can't be set up.
- **Game activity ("Playing X")**: the desktop shell recognises the game; the page only
  forwards what the shell says to share, as gateway `op 9`, from `src/stores/activity.ts` -
  started once from `installAppWideIndicators()` in `src/desktop/boot.ts` (main window only,
  never a popup or the phone app) and imported from nowhere else. Sharing is off by default
  and set per desktop account (Settings -> Activity, shown only when `gamesAvailable()`).
  On the display side `presence.byUser[id].activities` is written only by
  `setUserPresence(id, p, { activities: true })`, and only from the payloads the server puts
  activities on (PRESENCE_UPDATE, our own presence in READY / GET /users/@me, friend
  relationship entries, space member lists and SPACE_MEMBER_ADD); every other presence
  write leaves it alone, or opening a room would wipe a live game. Someone leaving everything
  that showed us their game (unfriend or block, `SPACE_MEMBER_REMOVE`, our leaving the space,
  a READY that no longer lists them) is cleared with `dropActivitiesOutsideAudience`, since
  no event would ever clear it. Our own presence is never seeded from a room participant or
  a member row (that is the others' view, where invisible reads offline); the status menu
  goes through `setOwnStatus`, which applies a change to or from invisible only after the
  PATCH, so the report's clear never reaches the gateway ahead of the status. The store only
  reports while this page's own desktop account (`pageDesktopAccountId()`) is the active one,
  the shell's `games_get_state` is for it, and no account switch is under way. Show a row's
  custom status through `customStatusOf` (the store's whenever it has the user, so a cleared
  one cannot come back from the snapshot and hide the game). Read the activity through
  `activityOf(userId)`, never from a snapshot, and render the name as plain text in a
  `<bdi>` (`SentenceWithName` in `src/components/ActivityStatus.tsx`). Shared, non-JSX rules
  (name cleaning, the duration formatter) live in `src/lib/activity.ts`.
- **Themes** (`src/theme/`): a theme is its colour tokens (`THEME_TOKENS`, each a
  `--color-*` variable in `index.css`'s `@theme`) plus optional CSS of its own, exported and
  imported as one CSS file (`themeCss.ts`) and shared through Discover's Themes tab. Use the
  tokens instead of fixed palette colours for anything a theme should reach (presence indicators use
  `PresenceIcon` with `text-status-*`; on an avatar it is `PresenceBadge` as the last child of a
  `presence-host` wrapper, which sizes it from the avatar and notches the avatar around it -
  never a fixed size or a ring in a surface colour, cautions `text-warning`). Theme CSS may style anything but load nothing:
  `cssSafety.ts` mirrors the server's rule (equinox `internal/themecss`), checked before a
  theme is kept *and* before it is applied, with the shared vectors in
  `npm run check:theme-css`. The personal Custom CSS box stays unrestricted - it is the
  person's own, not something they installed.
  The theme editor (`src/components/themeEditor/`, `src/theme/parts.ts`, `partStyles.ts`) restyles
  the app part by part: each part is a public `app-*` class on the real element, and its changes
  are a marked block at the top of the theme's CSS. Those classes are in people's saved and shared
  themes: never rename, reuse or drop one. A new visible piece of UI gets its own class, a
  `THEME_PARTS` entry, a name in all six locales and a row in `docs/pages/09-themes.md`
  (`npm run check:theme-parts`). Selected/on/speaking is `app-active`. The editor's own UI
  uses none of these classes, so no theme can break it.
- **Solid.js `<select>` gotcha**: the native `value` prop can silently fail to apply if
  set before/independent of its `<option>` children rendering. `src/components/ui/
  Select.tsx` already works around this with a `ref` + `createEffect` re-assert — don't
  regress it if you touch that component.
- **Reuse existing UI building blocks** before adding new ones: `EmojiPicker` (unicode +
  custom space emoji, already used by the composer and message reactions),
  `ResponsiveDialog`, `Tooltip`, `IconButton`, `UserCell`, the settings modal shells
  (`SettingsShell`/`SettingsNav`/`SettingsPanel`). Check `src/components/` for something
  close before writing a new component from scratch.
- **Avatars**: every round avatar is `MessageAvatar`, and it must be told what it pictures -
  `user` (a person or bot: object or id) or `initial` (a space or application). A person
  without an avatar, or whose avatar fails to load, gets their default avatar
  (`src/lib/defaultAvatar.ts`, images in `public/avatars/default/`): `(homeId >> 22) % 8`,
  where `homeId` is `origin_id` for someone from another instance, so they look the same
  everywhere. Never show a person as a letter, and never reorder the eight images - other
  clients and the docs compute the same index.
- **Developer platform & profile badges (client)**: the **Developers** settings section
  (`src/components/settings/DevelopersSettingsPage.tsx`) manages a person's OAuth2
  applications and bots - name/description/redirect URIs, the bot card with its **Public
  bot** switch and *Add to a space* shortcut, and an **OAuth2 URL generator** (scopes, bot
  permissions grouped like the role editor, redirect URI) - and links to the docs. The
  standalone consent screen at `/oauth2/authorize` (`src/pages/OAuthAuthorizePage.tsx`)
  drives the authorization-code flow and, with the `bot` scope, the bot installer (space
  picker over the spaces the person manages, requested permissions with the ungrantable
  ones greyed, a success card when there is no redirect). **Account → Authorized Apps**
  (`AuthorizedAppsSettingsPage.tsx`) lists grants and revokes them. All through
  `src/api/developers.ts`; a client secret or bot token is shown once in a copy-now banner
  and never persisted. A bot's user id is its application's client id, so the profile
  popover and full modal offer *Add to Space* on any bot whose application still exists
  (`getPublicApplication`). Roles with `bot_id` are **managed bot roles**: show the bot
  chip, never offer delete or assignment. Profile badges come from a user's `public_flags`
  bitfield: `src/lib/badges.ts` maps bits to icons and `src/components/UserBadges.tsx`
  renders them (plus a BOT tag from the `bot` flag) beside the name in the profile popover
  and full modal. Thread `public_flags`/`bot` through any new user-shaped payload the same
  way the existing subjects do.
- **Developer docs site** (`docs/pages/*.md` + `docs/template.html`, `theme.css`,
  `docs.js`, built by `scripts/docs-plugin.mjs`): served at `/docs/` in dev and emitted
  into `dist/docs/` by `vite build`, so every instance ships it. Plain Markdown with a
  front-matter block; standalone pages with their own strict CSP and no third-party
  assets. When you change an endpoint, scope, gateway event or permission bit, update the
  page that documents it in the same change. `npm run docs:build` writes the site to a
  directory for a quick look.

## Verification expectations

Before calling frontend work done: `npm run typecheck` and `npm run lint` must report no
errors. The lint config carries `eslint-plugin-solid`, which catches the bug class tsc
cannot: a component body runs once, so `props.x ? a : b` or an early `return` there freezes
at its mount-time value (a `<Show>` is the fix). Treat a `solid/reactivity` warning on a
`props.*` read or an early return as a real bug; the ones on imperative store reads inside
promise callbacks and event handlers are known false positives. Then actually start
the dev server and exercise the feature in a browser — click through the golden path and
at least one edge case, and check the console for new errors. Type-checking verifies code
correctness, not feature correctness; don't claim a UI change works without having seen it
render.

## Agent skills

### Issue tracker

Issues live in this repository's GitHub Issues (`StrafeChat/web.strafe.chat`), worked with the `gh` CLI; external PRs are not triaged. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, each label named after its role: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repository root, created when a term or decision is settled. See `docs/agents/domain.md`.
