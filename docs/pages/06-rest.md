---
title: REST API
description: Reference for the endpoints bots and applications use - the instance, users, spaces, members, roles, invites, rooms, messages, reactions, attachments, webhooks, bridges, GIFs, the image proxy - plus error and rate-limit behaviour.
---

# REST API

All paths are relative to this instance's API base: <code data-instance="api">https://your-instance.example/api</code>. Authenticate with `Authorization: Bot <token>` (bots) or `Authorization: Bearer <access token>` (OAuth2, scoped endpoints only). Send and expect JSON; ids are strings.

**Who can call what.** Every endpoint below accepts a bot token unless marked *session only*. OAuth2 tokens reach only the endpoints marked with a scope. A bot is checked against its permissions in the space or room like any member.

## Instance

### `GET` / — *no auth*

What this instance is and what it has switched on. Clients read it before anyone signs in.

```json
{ "strafe": { "version": "…" }, "federation": { "enabled": true, "domain": "your-instance.example" }, "features": { "captcha": { "enabled": true, "provider": "altcha" }, "email": { "enabled": true, "verification_required": false }, "invite_only": { "enabled": false }, "voice": { "enabled": true }, "gifs": { "enabled": true, "providers": ["giphy"] }, "activities": { "enabled": true }, "game_details": { "enabled": true }, "recent_activity": { "enabled": true }, "listening": { "enabled": true }, "age_restricted": { "enabled": false } }, "services": { "cdn": { "enabled": true, "url": "…" }, "voice": { "enabled": true, "url": "…" } } }
```

`community_invite_url`, when present, is the official community invite configured by this instance (`COMMUNITY_INVITE_URL`). Clients show a join button on Home and hide it when absent. It is an absolute HTTP(S) URL; visiting it never joins automatically.

`strafe.regions`, when present, lists the regions of an instance that runs in more than one place, so a client can let people choose which one to connect to: `[{ "id": "germany", "name": "Germany", "api_url": "https://…/api", "gateway_url": "wss://…/gateway/events", "lat": 51, "lon": 10.2 }]`. Every region is the same instance with the same accounts and messages; `id` is the `region` the gateway names in `READY`. It is absent on an instance with one region. Each address reaches that one region only, so go back to the instance's own address when it stops answering.

`features.gifs.providers` lists the GIF providers (`giphy`, `heypster`) this instance has an API key for, and `enabled` is true when there is at least one; see [GIFs](#gifs). The keys themselves never leave the server.

`features.age_restricted.enabled` is true when the instance has [age-restricted rooms and spaces](#age-restricted-rooms-and-spaces). Off, the default, it shows them to nobody.

`features.sso` is `{"mode": "off" | "optional" | "required", "button_label"}`: whether the instance signs people in through its own identity provider; see [Single sign-on](#single-sign-on-session-only).

`features.activities.enabled` is true when the instance takes activities ("Playing …") over the gateway's `op 9` and shows them on presences; see [Gateway › Activity](/docs/gateway/#activity). Clients send none to an instance without it. `features.listening.enabled` is true when `op 9` also takes a song (`"type": "listening"`) and presences carry it as `listening`; an instance without it refuses a report that has one.

`features.game_details.enabled` is true when the instance looks up games on IGDB (its operator set Twitch credentials); see [Games](#games). `features.recent_activity.enabled` is true when accounts may keep recent activity on their profile; see [Recent activity](#recent-activity-session-only).

## Users

### Registration and sign-in

`POST /auth/register` requires `email`, `username`, `password` and `date_of_birth`. Send the date as an RFC 3339 timestamp such as `2000-02-29T00:00:00Z`. Password and SSO registration both require a birth year of 1900 or later and a minimum age of 13 on the current UTC date. An invalid or missing date returns `400`. Instance captcha and invite requirements still apply.

Managing two-factor authentication under `/users/@me/2fa` requires the person’s own signed-in session. Bot credentials receive `403 session_required` on all of these settings endpoints.

Every change to a second factor needs the account password in the JSON body, and one of the account's second factors once it has any: `{ "password": "…", "code": "123456" }`, with `recovery_code` or `passkey` (see [passkeys](#passkeys)) as the alternatives to `code`. That covers adding one (`POST /users/@me/2fa/totp/setup` and `POST /users/@me/2fa/webauthn/register/begin`), removing one (`POST /users/@me/2fa/totp/disable` and `DELETE /users/@me/2fa/webauthn/:credential_id`) and regenerating recovery codes (`POST /users/@me/2fa/recovery_codes/regenerate`).

| Answer | Meaning |
| --- | --- |
| `400 password_required` | No password was sent |
| `401 invalid_password` | The password is wrong. The second factor was not looked at, so nothing is used up |
| `403 mfa_required` | The account has a second factor and none was sent |
| `400 invalid_body` | More than one of `code`, `recovery_code` and `passkey` was sent |
| `401 invalid_code`, `401 invalid_recovery_code`, `401 invalid_passkey_response`, `409 passkey_check_expired` | The second factor was refused. An authenticator code works once, including one just used to sign in |
| `429 reauth_locked` | 10 wrong passwords or codes within an hour, counted per account across all of these |

An authenticator setup must be finished with `POST /users/@me/2fa/totp/enable` within 15 minutes, or it returns `409 totp_not_set_up` and has to be started again.

The first authenticator or passkey enrollment issues a fresh set of recovery codes. Additional factors share the remaining codes. Removing the last factor retires that set. Regenerating codes with no active factor returns `409 second_factor_required`. If another settings change is in progress, expect `409 factor_change_busy` and retry after it completes.

A pending sign-in can create only one session across all second factors. If the account was banned during sign-in, completing the second factor returns `403 banned`.

#### Passkeys

The relying party ID is the hostname of `WEB_URL`. The browser origin includes the scheme, hostname and any non-default port. Paths, queries and fragments are ignored. A passkey works only on the hostname it was registered on. After an instance moves to another one, `GET /users/@me/2fa` lists its older passkeys with `usable: false` and `made_on` (the old hostname, when known). They still count as a second factor, so sign-in still asks for one, but `webauthn` is no longer among the offered `methods`. With no other factor that list is empty, and a recovery code is the way in. Before moving, make sure people have their recovery codes or an authenticator app.

- To register a passkey, call `POST /users/@me/2fa/webauthn/register/begin`, then `POST /users/@me/2fa/webauthn/register/finish`. Each endpoint allows 10 requests per minute per account. On `429`, wait for the time in `Retry-After`. An account with 20 or more passkeys receives `409 passkey_limit` on registration. Existing keys remain usable and can be removed.
- To complete sign-in, call `POST /auth/2fa/webauthn/begin`, then `POST /auth/2fa/webauthn/finish`. An authenticator counter warning or a conflicting credential update returns `401 invalid_passkey_response`. If saving the credential fails, Equinox issues no session.
- To confirm a request that asks for a second factor (changing a second factor, an email change, a data export, deleting the account), call `POST /users/@me/2fa/webauthn/verify/begin`. It answers `{ "publicKey" }`, or `404 passkey_not_found` when the account has no passkey that works here. Pass that to `navigator.credentials.get()` and send the resulting credential as `passkey` in the request, beside `password`. Each challenge is good for one request within two minutes, after which the answer is `409 passkey_check_expired`. A wrong password does not use it up. 10 per minute per account.

Each challenge is single-use. Start again at the corresponding `begin` endpoint after a failed attempt.

### `GET` /users/@me — *scope: identify or email*

The authenticated account. `email` is present for sessions and bots (a bot's is synthetic) and for OAuth2 tokens with `email`.

```json
{ "id": "…", "email": "", "username": "Docs_Bot", "display_name": "Docs Bot", "bio": "", "about_me": "", "pronouns": "they/them", "birthday": "09-01", "birthday_opt_in": true, "avatar": "", "banner": "", "accent_color": "", "public_flags": 0, "bot": true, "presence": { "status": "online" } }
```

`presence` is [the presence object](#the-presence-object), as only you see it. Its `activities` reach sessions and bots only: an OAuth2 access token gets the status and custom status but never the activity, since no scope asks for it.

`pronouns` is free text (max 40 characters) and is public, like the bio - it rides along on every user object (message authors, `mention_users`, space members, relationships). `birthday` is `"MM-DD"` with no year, derived from the date of birth given at registration, and `birthday_opt_in` says whether the account wants it announced in spaces. The owner's own `birthday` is returned whether or not they opted in so their settings can show it; on other people's user objects both `birthday` and `is_birthday` appear only after they opt in.

### Deleted accounts

An account can be deleted for good by the person it belongs to ([below](#deleting-your-account-session-only)) or by an instance administrator, and a bot goes with its application. Its username and email address are free again at once, but what it wrote stays: its messages, reactions and pins keep their `sender_id`, and wherever a user object for it is still embedded - a message's `author`, `mention_users`, a `referenced_message`'s author, a PM's `participants` - the server sends a placeholder instead:

```json
{ "id": "…", "username": "", "display_name": "", "avatar": "", "bot": false, "system": false, "deleted": true }
```

`deleted` is present (and `true`) only on that placeholder. Show it as "Deleted User", and never resolve it to an account by name: the username is empty on purpose, because someone else may register the old one and get a new id. Ids are never reused. A deleted account is no longer in any member list, friend list or group PM. A 1:1 PM with it stays readable, but sending (or calling) there answers `403` `this account no longer exists` (`code: "recipient_deleted"`). On another instance the account's copy is kept as a blank placeholder in the same way.

### The presence object

```json
{ "status": "online", "custom_status": "brb", "activities": [ { "type": "playing", "name": "Factory Builder", "started_at": 1761000000000 } ] }
```

| Field | |
| --- | --- |
| `status` | `online`, `idle`, `dnd` or `offline`. Your own presence can also be `invisible`; everyone else sees an invisible account as `offline`. An Online account can appear `idle` automatically when all live app connections report inactivity ([Gateway › Automatic idle](/docs/gateway/#automatic-idle)); this does not change the saved manual status |
| `custom_status` | The account's custom status, absent when there is none |
| `listening` | What the account is listening to right now, absent when nothing: `type` `"listening"`, the track's `name`, and when known `artist`, `album`, `player`, `started_at` and `ends_at` (unix ms, for a progress bar) and `art` (the cover through this instance's image proxy). Same source, lifetime and audience as `activities`; never kept in recent activity, and its `art` is never relayed to other instances. Show every text field as plain text |
| `activities` | What the account is doing right now, absent when nothing: at most one entry, `type` `"playing"`, the game's `name` (1-128 characters; show it as plain text) and `started_at` (unix ms). Set over the gateway with [`op 9`](/docs/gateway/#activity) and kept only in the instance's short-lived cache while the reporting connection is open - never in its database. It appears on your own presence, on space [member objects](#the-member-object) and on friends' entries - never while the account appears offline or invisible to you, and not on every user object: a message author or a PM's recipients carry none, so keep the last value you saw rather than clearing it from those. Sessions and bot tokens see it; an OAuth2 access token never does (`GET /users/@me` gives it the status without `activities`) |

### `PATCH` /users/@me

Each account can make 20 profile update requests per minute. Repeating the same status and custom status does not send another `PRESENCE_UPDATE`.

Update the account's profile: `display_name` (max 32 characters), `bio` (max 8000), `about_me` (max 190), `pronouns` (free text, max 40 characters; `""` clears it), `birthday_opt_in` (`true` lets spaces celebrate the account's birthday - the server keeps the announcement index itself), `block_bot_pms` (`true` stops bots from starting PMs with the account - Settings > Privacy > Allow PMs from bots; private, returned only to the owner by `GET /users/@me` and in `READY`), `accent_color` (hex), `presence` (`{"status": "online" | "idle" | "dnd" | "invisible", "custom_status": "…"}` - `activities` is not set here but over the gateway). Avatar and banner are uploaded with `POST /users/@me/avatar` and `/users/@me/banner` (multipart `file`); `PATCH` only clears them (`"avatar": ""`, `"banner": ""`), after which the account shows its [default avatar](#default-avatars). In non-leap years, spaces celebrate February 29 birthdays on February 28 (UTC). The date of birth itself cannot be changed over the API. The email address is not changed here; see [Email address](#email-address-session-only).

### Bio formatting

Account, bot and per-space bios share an 8,000 Unicode character limit (after trimming). About Me remains a separate 190-character summary. Bio source preserves line breaks and supports Markdown headings, lists, tables, links, code and quotes; safe HTML such as `<details>`, `<summary>`, `<u>`, `<mark>`, `<sub>` and `<sup>`; and LaTeX math using `$…$`, `$$…$$`, `\(…\)`, `\[…\]` or fenced `math` / `latex` / `tex` blocks. Unicode emoji and `:shortcodes:` use the viewer’s selected emoji provider. Custom emoji use `<:name:id>` / `<a:name:id>` and can be inserted with the bio editor’s emoji picker. Emoji inside code samples stay literal; unknown shortcodes and unavailable custom emoji remain readable. The full profile and editor preview use the same renderer. Scripts, custom styles and embedded media are removed. Math renders locally with KaTeX, with HTML and URL commands disabled.


### Default avatars

A user whose `avatar` is empty (`""`, absent or `null`) - and a deleted account's placeholder, which still carries its `id` - is shown with one of eight default avatars, the same way Discord picks a "Default User Avatar". Every instance serves them from its web client, as fixed-size 256x256 PNGs:

```
https://<web client origin>/avatars/default/<index>.png
```

```js
index = (BigInt(homeId) >> 22n) % 8n
```

`homeId` is the id the user's **home** instance knows them by, so a person has the same default everywhere. For someone from another instance that is the `origin_id` their user objects carry (beside `home_domain`; the `id` is only this instance's copy of them). For a local account, `origin_id` - when present - equals `id`; use `id` when there is no `origin_id`. An id that is missing or not a snowflake gets index `0`. Bots follow the same rule with their user id, which is their application's client id.

The order is part of the contract and never changes: `0` green, `1` teal, `2` blue, `3` violet, `4` pink, `5` red, `6` orange, `7` slate. The same image applies inside a space when the member has no `space_avatar` and no global `avatar`, and wherever an avatar URL fails to load.

### `GET` /users/@me/spaces — *scope: spaces*

The account's spaces with `owner` and its space-wide `permissions` there. See [OAuth2 › Listing the person's spaces](/docs/oauth2/#listing-the-persons-spaces).

### Connections

Accounts a person has elsewhere, verified, on their profile. Each has a **visibility**: `me`, `friends`, `spaces` (friends and people sharing a space) or `everyone`; a new one starts at `me`. Strafe keeps the account's name, a link and how it was verified: no third-party token outlives the verification.

| Provider | How it is verified | Offered |
| --- | --- | --- |
| `domain` | A TXT record `_strafe-verify.<domain>` = `strafe-verify=<token>`, or the same line at `https://<domain>/.well-known/strafe-verify`; re-checked weekly | Always |
| `fediverse` | The person's Strafe address (`https://<instance>/@<username>`) in a profile field or the bio, read through WebFinger and the ActivityPub actor; re-checked weekly | When the instance has a web URL |
| `bluesky` | AT Protocol OAuth: the account that signs in must be the handle's DID | When the API has a public https URL (or runs on loopback in development) |
| `github`, `discord` | OAuth with the operator's own app | When the operator configured one |

A re-check that finds no proof twice in a row marks the connection unverified (`verified: false`); it stays on the profile without the mark.

#### `GET` /users/:id/connections

What the caller may see: `{ "connections": [{ "provider", "name", "url", "verified", "verified_by" }] }`. `verified_by` is the account's home instance; a remote account's connections are asked of its home, which decides for the caller. A block either way shows nothing.

#### `GET` /users/@me/connections — *scope: connections for OAuth2 tokens*

With a session: every connection (`id`, `provider`, `name`, `url`, `method`, `verified`, `visibility`, `position`, `verified_at`, `checked_at`), the `settings` (`public_page`), the account's `address` and the instance's `providers`. With an OAuth2 token: only the connections visible to everyone, in the shape above.

#### Adding one (session only)

- `POST /users/@me/connections/:provider` with `{ "identifier"? }` starts: for a proof provider the answer has `instructions` (`dns_name`, `dns_value`, `https_url`, `https_body`, or `address`) and a `challenge_id`; for an OAuth one an `authorize_url` to send the browser to. It comes back through `GET /connections/:provider/callback`, which ends on `<web>/settings/connections?connected=<provider>` or `?error=<code>`. A challenge lasts 30 minutes.
- `POST /users/@me/connections/:provider/verify` with `{ "challenge_id" }` looks for the proof now: `422 proof_not_found` with `reason` `not_found`, `unreachable`, `signed_fetch` (the server only answers signed requests) or `mismatch`.
- `PATCH /users/@me/connections/:provider/:id` with `{ "visibility"?, "position"? }`; `POST …/:id/recheck`; `DELETE …/:id`. `:id` is URL-encoded (an actor URL, a DID).
- `PATCH /users/@me/connections/settings` with `{ "public_page" }` turns the public page at `<web>/@<username>` on or off (off by default); `GET /public/users/:username` is its data, with no auth.

One identity belongs to at most one account per instance: a second claim answers `409 connection_claimed`. At most 20 connections per account (`409 connection_limit`). `USER_CONNECTIONS_UPDATE` arrives on the account's own channel when they change.

### Games

`POST /games/lookup` with `{"names": ["Hades", …]}` (1 to 20 names, as activities carry them) answers `{"games": {"Hades": {…} | null}}`: what IGDB knows about each game, or `null` when it knows no game by that name. A name left out of the answer could not be looked up this time (IGDB failed, or the request's share of lookups ran out); ask again later. `404 game_details_off` when the instance has no IGDB credentials, `502 game_details_unavailable` when IGDB failed for every name. A game is:

```json
{ "igdb_id": 113112, "name": "Hades", "summary": "…", "url": "https://www.igdb.com/games/hades--1", "release_year": 2020, "genres": ["Role-playing (RPG)"], "platforms": ["PC", "Switch"], "developers": ["Supergiant Games"], "cover": "https://your-instance.example/api/media/v1/external/…" }
```

Every field but `igdb_id` and `name` may be missing. `cover` is on the instance's image proxy, never IGDB's own address; a client loads covers from there only. The instance asks IGDB with the game's name and nobody's identity, and keeps the answer a week. Show the text as plain text, and credit IGDB with a link to `url`.

### Recent activity (session only)

The games an account played in the last 14 days, shown on its profile. Off until the account turns it on; turning it off deletes it. Only games the account shares (its [activity](/docs/gateway/#activity)) are kept, nothing while it appears invisible, and never for bots. A game is `{ "name", "started_at", "last_played_at", "game"? }` (unix ms; `started_at` is when its last session started, `game` the details above when the instance has them), most recent first, at most 20.

- `GET /users/@me/recent-activity` answers `{ "enabled", "games" }`.
- `PATCH /users/@me/recent-activity` with `{"enabled": true | false}` switches it, and answers the same.
- `DELETE /users/@me/recent-activity?name=Hades` removes one game; without `name`, every game. `204`.
- `GET /users/:id/recent-activity` answers `{ "games" }`: the account's recent activity when the caller is its friend or shares a space with it (and neither blocked the other), otherwise an empty list. Bots always get an empty list. For an account on another instance, that instance is asked and decides.

### Spaces list layout (session only)

How the person has arranged their spaces list, shared by all their clients: `rail` (space and folder ids in display order), `order` (their order of their spaces) and `folders` (`id`, `name`, `color`?, `icon`?, `use_space_icons`?, `space_ids`, `order`).

- `GET /users/@me/space-layout` answers `{ "layout", "updated_at" }`; both are `null` until a client has saved one.
- `PUT /users/@me/space-layout` with a whole layout replaces it; the newest save wins. Up to 600 rail and order entries, 100 folders of up to 200 spaces, ids up to 80 printable ASCII characters, folder names up to 100 characters. `USER_SPACE_LAYOUT_UPDATE` carries the saved layout to the account's other sessions.

Whether a folder is collapsed is left to each device and is not part of the layout. Ids of spaces the person has left are kept as sent; clients skip them.

### Saved messages (session only)

A private list of up to 500 messages to come back to, each with an optional reminder. It holds only which messages: read each one at `GET /rooms/:id/messages/:msg_id`, which answers `403` or `404` once the account may no longer see it or it was deleted. Nobody else is told. Bots get `403`.

An item is `{ "message_id", "room_id", "saved_at", "remind_at", "reminded_at", "reminder_failed" }`. `reminded_at` is when the reminder went off, and stays set until the reminder is changed or cleared.

- `GET /users/@me/saved-messages` answers `{ "items" }`, newest first. 60 per minute.
- `PUT /users/@me/saved-messages/:room_id/:message_id` saves a message you can read and answers the item. `{ "remind_at": "<RFC 3339 time>" }` sets a reminder, up to a year ahead (`400 invalid_remind_at`); `null` clears it; left out, an existing one stays. `409 saved_messages_full` at the limit. 60 per minute.
- `DELETE /users/@me/saved-messages/:message_id` removes it, with its reminder. `204`, also when it was not there. 120 per minute.

A reminder normally arrives within about 15 seconds of its time, as `SAVED_MESSAGE_REMINDER` on the gateway and a push to the account's devices. After downtime, the worker catches up for up to seven days. If the reminder is still undelivered after that, `reminder_failed` is true until you clear it or choose a new time.

### Scheduled messages (session only)

Messages you wrote to be sent later: up to 50 waiting, up to a year ahead. For people, not bots or OAuth2 tokens.

In a plaintext room the server sends the message, with the same checks as `POST /rooms/:id/messages` at that moment. In an end-to-end encrypted room it cannot: `content` is encrypted to your own devices, and one of them sends the message.

An item is `{ "id", "room_id", "encrypted", "content", "reply_to_id", "reply_mention", "attachments", "send_at", "created_at", "status", "error" }`. `status` is:

| Status | Meaning |
|---|---|
| `scheduled` | Waiting for its time |
| `due` | Encrypted only: its time has come and one of your devices has to send it |
| `sending` | Being sent |
| `failed` | Not sent. `error` is the refusal, `{ "status", "error", "code"? }`. `interrupted` means the attempt was cut short and the message may have gone out; `encryption_changed` that the room's encryption was turned on or off since it was written. `schedule_missed` means a plaintext message missed the seven-day delivery window. You can send it now or reschedule it. Encrypted drafts stay due until a device can send them. Failed sends are never retried automatically |

- `GET /users/@me/scheduled-messages` answers `{ "items" }`, soonest first. 60 per minute.
- `POST /users/@me/scheduled-messages` with `room_id`, `send_at` (RFC 3339) and `plaintext`, or `ciphertext` for an encrypted room; optionally `reply_to_id`, `reply_mention` and `attachments` (ids of your uploads to that room, kept until 30 days after `send_at`). `400 invalid_send_at`, `400 empty_message`, `409 encryption_changed`, `409 scheduled_messages_full`, or the refusal sending now would get. 20 per minute.
- `PATCH /users/@me/scheduled-messages/:id` with `content`, `send_at` or both. The resulting time must be in the future; a failed one is scheduled again. `409 scheduled_message_busy` while it is being sent. 60 per minute.
- `DELETE /users/@me/scheduled-messages/:id` cancels it. `204`, also when it was already gone. 60 per minute.
- `POST /users/@me/scheduled-messages/:id/send` sends it now. For an encrypted room the body is the message encrypted for its members, as `POST /rooms/:id/messages` takes it (`ciphertext`, `sender_device_id`, the mentions); the reply and files are the item's. `204`, or the refusal. Of several devices, one gets `204`; the others get `409 scheduled_message_busy` or `404`. 15 per 10 seconds.

A message goes out within about 15 seconds of its time. One refused by slowmode is put off until it ends.

### Exporting your account (session only)

Everything the instance holds about your account, as a zip of JSON files with an `index.html` that explains them. For people, not bots or OAuth2 tokens.

- `POST /users/@me/export` with `password`, a `code`, `recovery_code` or `passkey` when the account has a second factor, and `files` (`true` to put your avatar, banner and uploads in the archive; otherwise only their addresses are in it). `201 { "download", "expires_at" }`: `download` is a path on the API that works once, within 5 minutes, and only while the session that asked is signed in. The refusals are those of [deleting your account](#deleting-your-account-session-only). The official account sends you a message about it. 10 per hour.
- `GET /exports/:ticket` is that path. It needs no `Authorization`, since the ticket is one. The archive is made while it downloads and nothing is kept, so an interrupted download cannot be resumed: ask again. `410` once used or expired, `503` with `Retry-After` when the server is making as many as it takes on at once (the link stays good).

`export.json` describes the archive: `format` (`strafechat.account-export`), `version`, `contents` and `incomplete`, which names anything that could not be read. The messages are yours only, from every room this instance can still connect you with; a room you can no longer see has no name. Secrets, tokens and keys are never included.

The server cannot read end-to-end encrypted messages, so the archive only counts them. A device exports those itself, with its own keys:

- `GET /users/@me/export/rooms` answers `{ "rooms" }`, every room you may have written in. 10 per minute.
- `GET /users/@me/export/encrypted?rooms=<ids>&before=<id>` answers `{ "items", "next" }`: up to 100 of your own encrypted messages (`id`, `room_id`, `sender_id`, `sender_device_id`, `ciphertext`, `reply_to_id`, `created_at`, `updated_at`) in up to 50 rooms, room by room, newest first. `next` is `{ "room_id", "before" }`: ask again with the rooms from that one on, or `null` at the end. 120 per minute.

### Ignoring someone (session only)

An ignore is private and one-way: the person is never told, nothing they do is refused, and a friendship stays as it is. Clients collapse their messages in shared rooms, and the server neither pushes their messages and calls to you nor counts their mentions towards your badges. It works for people on other instances too; their instance does not learn of it.

- `PUT /users/@me/relationships/:user_id/ignore` ignores them, `DELETE` stops. Both answer `204`, also when nothing changed; `400` for yourself, `404` for someone who does not exist.
- Your other sessions get a `RELATIONSHIP_ADD` with the entry's new `user_ignored`, or a `RELATIONSHIP_REMOVE` when the ignore was all there was.

### Email address (session only)

Reading and changing the account's own address. Only a person's session may call these: a bot token gets `403 session_required`, an OAuth2 token `403 insufficient_scope`. Every route answers the same object, with `Cache-Control: no-store`:

```json
{ "email": "jane@example.com", "verified_email": true, "pending": { "email": "jane@new.example", "expires_at": "2026-11-15T15:04:05Z" } }
```

`verified_email` means the same as on `GET /users/@me`. `pending` is `null` when no change is waiting; otherwise it is the address that was asked for, in full, and when the request lapses (RFC 3339, UTC).

| Method and path | |
| --- | --- |
| `GET` /users/@me/email | The current state |
| `POST` /users/@me/email `{"email", "password", "code"?, "recovery_code"?, "passkey"?}` | Ask for a change. `202` with `pending` set on an instance that can send email; `200` with the change already applied (and `verified_email: false`) on one that cannot |
| `POST` /users/@me/email/pending/resend | Send the confirmation again (`202`). The link that was sent before stops working |
| `DELETE` /users/@me/email/pending | Cancel the pending change (`200`, `pending: null`). Answers `200` when nothing was pending, too |
| `POST` /users/@me/email/confirm `{"token"}` | Redeem the token from the link (`200`, `pending: null`, `verified_email: true`). Confirming the same token again within the hour also answers `200` |

How a change goes:

- **With email on** (`features.email.enabled` on `GET /`), nothing changes until the link sent to the new address is opened while signed in to the same account (the link is `<instance>/confirm-email?token=…`; a client confirms with the token). The answer to the request is the same `202` whether or not the new address is free; if it belongs to another account, that address is told so and no link is issued.
- An account has **at most one pending change**, and it lasts **1 hour**. A newer request replaces the older one, whose link stops working.
- The old address is told that a change was asked for and, once confirmed, that it happened - with the new address masked (`j***@g***.com`), never in full.
- **Without email**, the change applies as soon as the request is re-authenticated, and the new address is unverified. A taken address answers `409 email_in_use`.
- **Re-authentication** on every request: `password`, plus one of `code` (from the authenticator app), `recovery_code` (consumed) or `passkey` (see [passkeys](#passkeys)) when the account has a second factor.

### Single sign-on (session only)

For first-party clients: an instance with `features.sso.mode` other than `off` signs people in through its OpenID Connect provider. Bots and OAuth2 tokens never use these endpoints. The provider sends every sign-in back to `<web>/auth/sso/callback`, which forwards it to the app that started it according to the `state` (`<client>.<intent>.<port>.<random>`: client `w` web, `m` mobile → `strafe://auth/sso?code&state`, `d` desktop → `http://127.0.0.1:<port>/sso?code&state`; intent `l` sign in, `k` link, `r` re-authenticate).

| Method and path | |
| --- | --- |
| `POST` /auth/sso/start `{"client": "web" \| "mobile" \| "desktop", "loopback_port"?}` — *no auth* | `{"authorization_url", "state", "client_binding"}`. Keep `client_binding`; send the person to `authorization_url` |
| `POST` /auth/sso/complete `{"code", "state", "client_binding"}` — *no auth* | A session `{"token", "user"}`, an MFA challenge as from `/auth/login`, `{"registration_required": true, "registration_ticket", "email", "suggested_username", "expires_in"}`, or `409 sso_link_required {"link_ticket", "email"}` |
| `POST` /auth/sso/register `{"registration_ticket", "username", "date_of_birth"}` — *no auth* | `201` with a session: the new account, which has no password and the provider's verified email |
| `POST` /auth/login `{"email", "password", "sso_link_ticket"}` | Sign in to link: as a normal sign-in, and the one password sign-in an SSO-only instance takes from non-administrators |
| `POST` /users/@me/sso/link `{"link_ticket"}` | Link the identity the ticket carries to this account |
| `GET` /users/@me/sso | `{"linked", "linked_at"?, "has_password"}` |
| `POST` /users/@me/sso/start `{"client", "intent": "link" \| "reauth", "loopback_port"?}` | As `/auth/sso/start`, for the signed-in account |
| `POST` /users/@me/sso/complete `{"code", "state", "client_binding"}` | `{"linked": true, "linked_at"}` or `{"step_up_token", "expires_in"}` |
| `DELETE` /users/@me/sso | Disconnect (only while the account has a password and the instance does not require SSO) |

- **A step-up token** (`ssostep_…`, five minutes, this account only) goes wherever a request asks for `password` to confirm something: the key backup, two-factor changes, an email change, deleting the account. The account's own second factor is still asked for when it has one.
- A completed sign-in must present the `client_binding` its start returned, and a `state` finishes one sign-in at most.
- With `mode` `required`, `/auth/login` (except for instance administrators, or with an `sso_link_ticket`), `/auth/register`, the password reset and the email change answer `403 sso_required`.

| Status | `code` | When |
| --- | --- | --- |
| 400 | `sso_state_invalid` | Unknown, expired or used `state`, or the wrong `client_binding` |
| 400 | `sso_ticket_invalid` | The registration or link ticket expired (15 minutes) or was used |
| 400 | `invalid_date_of_birth` | Missing, before 1900, in the future, or under 13 |
| 403 | `sso_required` | The instance signs in with SSO only |
| 403 | `sso_email_unverified` / `sso_email_domain` | The provider shared no verified email, or one outside `SSO_ALLOWED_EMAIL_DOMAINS` |
| 403 | `sso_no_account` | Nobody here has this identity and the instance creates no accounts through SSO |
| 403 | `sso_identity_blocked` | The identity's account was banned and deleted |
| 403 | `sso_wrong_account` / `sso_identity_mismatch` | A link or re-authentication finished by another account, or with another identity |
| 403 | `banned` | As for `/auth/login` |
| 404 | `sso_disabled` | SSO is off |
| 409 | `sso_identity_taken` / `sso_already_linked` | The identity is another account's, or this account has a different one |
| 409 | `sso_registering` | An account for this identity is being created at this moment. Start again in a minute |
| 409 | `sso_no_password` | Disconnecting an account whose only way in is SSO |
| 409 | `username_taken` | Pick another on the finish-account step (the ticket survives) |
| 502 | `sso_provider_error` | The provider refused the code, or its tokens did not check out |
| 503 | `sso_unavailable` | The provider can't be reached right now |

### Deleting your account (session only)

A person can delete their own account, from a session only (a bot token gets `403 session_required`; an OAuth2 token is refused). Every instance's web client also has a page for it at `/delete-account`.

| Method and path | |
| --- | --- |
| `GET` /users/@me/deletion-preview | What deleting would do: `{"user_id", "username", "refusal", "blockers": {"owned_spaces", "owned_applications"}, "counts"}`. `refusal` is `"admin"` for an instance administrator (who cannot delete their own account; someone else has to remove the role first), otherwise `null` |
| `POST` /users/@me/delete `{"password", "code"?, "recovery_code"?, "passkey"?, "confirm_username", "delete_spaces"?, "delete_applications"?}` | Delete it now: `200 {"deleted": true, "spaces_deleted", "applications_deleted"}` |

- **Re-authentication** as for an email change: `password`, plus `code`, `recovery_code` or `passkey` when the account has a second factor (`403 mfa_required` without one, `401 invalid_password` / `invalid_code` / `invalid_recovery_code` / `invalid_passkey_response` for a wrong one, `409 passkey_check_expired`, `429 reauth_locked` after too many). `confirm_username` must be the username exactly (`400 confirm_mismatch`); it is checked first, so a typo never spends a code.
- **Spaces and applications the account owns** block it (`409 blocked`, with fresh `blockers`) unless `delete_spaces` / `delete_applications` say to delete them too. A space owned on another instance always blocks: transfer it there first.
- Every session ends: each gets [`SESSION_REVOKED`](/docs/gateway/) with `reason` `"self_deleted"`. The username and email address are free again when the request returns; what the account wrote stays, as [above](#deleted-accounts), and other instances that know it are told.
- No session is signed out by a change.

| Status | `code` | When |
| --- | --- | --- |
| 400 | `invalid_body` | `email` or `password` missing, more than one of `code`, `recovery_code` and `passkey` sent, or no `token` |
| 400 | `invalid_email` | Not a valid address |
| 400 | `email_unchanged` | The new address is the current one |
| 400 | `disposable_email` | The instance does not accept that domain |
| 400 | `email_change_token_invalid` | The link is unknown, expired, replaced by a newer request, or cancelled |
| 401 | `invalid_password` | Wrong password |
| 401 | `invalid_code` | Wrong or reused authenticator code (or a code for an account without one) |
| 401 | `invalid_passkey_response` | The passkey did not confirm it |
| 409 | `passkey_check_expired` | The passkey challenge was not asked for, was used, or is older than two minutes |
| 401 | `invalid_recovery_code` | Unknown or used recovery code |
| 403 | `mfa_required` | The account has a second factor and no code was sent |
| 403 | `session_required` | Not a person's session (a bot token, the instance's own account) |
| 403 | `email_change_wrong_account` | The link belongs to another account |
| 403 | `insufficient_scope` | An OAuth2 token |
| 404 | `no_pending_email_change` | Resend with nothing pending |
| 409 | `email_in_use` | Without email: the address is taken. On confirm: it was claimed by someone else meanwhile |
| 409 | `email_change_stale` | The account's address changed after the link was sent |
| 409 | `email_change_busy` | Another change to the account's address is in progress; try again |
| 429 | `email_cooldown` | One change mail a minute (request and resend share it) |
| 429 | `email_target_limited` | Three change mails to one address an hour |
| 429 | `reauth_locked` | Ten failed re-authentications in an hour |
| 503 | `email_disabled` | Resend on an instance without email |

Rate limits, per route (per IP / per account): `GET` 60 a minute / 30 a minute; request and resend 10 a minute / 5 per 15 minutes; cancel 30 a minute / 10 per 15 minutes; confirm 10 a minute / 10 per 15 minutes. Past one, the answer is `429` with `retry_after`.

A change reaches the account's own sessions as [`USER_EMAIL_UPDATE`](/docs/gateway/#account).

## Spaces

### `GET` /spaces

Every space the account is in, each with `roles`. Same shape as `READY.spaces`.

### `POST` /spaces

Create a space owned by the account: `{"name", "description"?}`. It starts with a text and a voice section, each holding a General room. Limited to 5 a minute.

With `"template": {"source": "discord", "code": "…"}` it is built from a Discord server template instead (`code` is the template code or its `discord.new/…` link): the template's sections, rooms, roles, role permissions and room overrides, its verification level, default notifications and system and inactive voice rooms. `name` and `description` fall back to the template's. Discord channel types map to rooms (announcement → announcement room, stage → [stage room](#stage-rooms), forum and media → forum); kinds Strafe has no room for are left out, as are age-restricted channels unless the instance [has such rooms](#age-restricted-rooms-and-spaces), Discord permissions with no Strafe counterpart and forum tags' custom emoji. Rooms start unencrypted. Errors carry a `code`: `template_invalid` (`400`), `template_not_found` (`404`), `template_unavailable` (`502`, Discord did not answer) and `templates_off` (`403`, the operator turned it off with `DISCORD_TEMPLATES=false`; `GET /` says so in `features.discord_templates`).

### `GET` /spaces/templates/discord/:code

What a space made from that template would hold, without making it - the same conversion `POST /spaces` uses. The instance fetches the template from Discord and keeps it for ten minutes. Limited to 10 a minute.

```json
{
  "source": "discord", "code": "hgM48av5Q69A", "name": "Friends & Family", "description": "", "usage_count": 69502,
  "roles": [ { "name": "Moderator", "color": 15158332, "hoist": true } ],
  "rooms": [ { "name": "Text Channels", "type": 5 }, { "name": "general", "type": 3, "parent": 0 }, { "name": "staff", "type": 3, "parent": 0, "private": true } ],
  "skipped": 0
}
```

`roles` are highest first without `@everyone`; `rooms` are in room-list order, `parent` is the index of the room's section, `private` means `@everyone` cannot view it, `announcement` marks an announcement room, `stage` a stage room, `age_restricted` an [age-restricted](#age-restricted-rooms-and-spaces) room, and `skipped` counts channels left out.

### `GET` /spaces/:id

One space (member only) with `roles`. `timed_out_until` is there only while you are [timed out](#timeouts-time-out-members) in it.

```json
{
  "id": "2102226824774811648", "name": "Unread Test Space 2", "name_acronym": "UTS", "description": "", "icon": "", "banner": "",
  "owner_id": "2102223172425220096", "everyone_role_id": "2102226824779005952",
  "system_room_id": "2102443061534523392", "system_room_flags": 0, "default_message_notifications": 0,
  "afk_room_id": null, "afk_timeout": 0, "widget_enabled": false, "features": [],
  "federation_policy": 0, "federation_instances": [], "age_restricted": false, "edit_history": false, "retention_days": 0,
  "roles": [ … ], "created_at": "…", "updated_at": "…"
}
```

### `PATCH` /spaces/:id — *Manage Space*

`name`, `description`, `system_room_id`, `system_room_flags`, `default_message_notifications` (`0` all messages, `1` only mentions), `afk_room_id`, `afk_timeout` (60, 300, 900, 1800 or 3600; `0` until it is set, which clients read as 300), `widget_enabled`, `widget_room_id`, `birthday_channel_id`, `birthday_message`. Room ids as strings; `""` clears one. `birthday_channel_id` must be a text room in the space (otherwise `400`) and is where the daily birthday greetings go; `birthday_message` is an optional template, max 500 characters, with `{user}` marking where the member is named - empty uses the default greeting.

Nothing on the server moves an inactive member to `afk_room_id`: each person's own client joins that room after `afk_timeout` seconds without them speaking, sharing video or using the app, so who speaks when is never reported. To everyone else it is a member changing rooms. Bots are not moved.

#### Which instances may join

`federation_policy` says whose accounts can become members: `0` anyone's (the default), `1` only those of the instance hosting the space, `2` those and the accounts of the instances in `federation_instances`, a list of 1–100 domains. Send the list with policy `2`, or alone to change it; the space's own instance need not be on it, and leaving policy `2` clears it. The rule applies to people and bots alike and to every way in: invites, Discover, `spaces.join` and adding a bot. Someone it keeps out gets `403` `this space does not let in accounts from that instance`, and a refused join uses up nothing of an invite. What the operators of the space's instance block comes first.

`age_restricted` marks the whole space for people aged 18 and over: see [Age-restricted rooms and spaces](#age-restricted-rooms-and-spaces).

`edit_history` keeps what messages said before they were edited: see [Edit history](#edit-history). Setting it to `false` deletes everything kept so far.

`retention_days` deletes messages once they are that many days old: see [Message retention](#message-retention).

A change removes nobody. The people already there stay until someone removes them.

### `GET` /spaces/:id/instances — *Manage Space*

How many members come from each instance, the space's own first: `[{"domain": "chat.example", "members": 12, "bots": 2, "admitted": true}]`. `admitted` is whether more could join from there as the space is set up now. 30 per minute.

### `POST` /spaces/:id/instances/remove-outsiders — *Kick Members*

Kicks members whose instance is not let in, bots included, up to 50 at a time. Answers `{"removed", "kept", "remaining"}`; call it again until `remaining` is `0`. `kept` counts those you cannot remove: the owner, yourself and anyone whose highest role is not below yours. It is complete once `remaining` is `0`. Each removal is in the audit log as a `member_kick` with the instance. 60 per minute.

### `GET` /spaces/:id/rooms

The space's rooms with overrides and, for the caller, read state. Same shape as `READY.space_rooms[id]`.

### `POST` /spaces/:id/rooms — *Manage Rooms*

`{"name", "type": 3 | 4 | 5 | 7 | 8, "parent_id"?, "e2ee_enabled"?, "user_limit"?, "bitrate"?, "stage"?, "link_url"?, "forum"?}`. Type `3` text, `4` voice (with `"stage": true` a [stage room](#stage-rooms); set here and never changed), `5` section, `7` [forum](#forum-rooms), `8` link. A **link room** has no messages: it is a `link_url` (`http` or `https`, at most 2048 characters, no username or password; `400 invalid_link_url` otherwise) that clients open when it is clicked - an address on the same instance opens inside the client. Returns the room (`201`). A space holds at most 500 rooms and 250 roles (`400` beyond that).

### `PATCH` /spaces/:id/rooms/:roomId — *Manage Rooms*

`name`, `topic`, `slowmode_seconds`, `e2ee_enabled` (text rooms; turning encryption **on** is one-way for existing history), `user_limit`, `bitrate`, `position`, `permissions_synced`, `announcement` (text rooms: makes it an [announcement room](#announcement-rooms); turning it off ends every follow of it), `link_url` (link rooms), `forum` (forum rooms, the whole [settings object](#forum-rooms)), `age_restricted` (any room but a section: marks it as [age-restricted](#age-restricted-rooms-and-spaces)), `spoiler` (any room but a section or a link room: makes it a [spoiler room](#spoiler-rooms)), `retention_days` (text and voice rooms: [deletes messages](#message-retention) once they are that old). A forum's `topic` is its post guidelines and may be 4096 characters. You must be able to view the room; `permissions_synced` rewrites the room's overrides, so it needs *Manage Roles* as well, and only for overrides you could have written yourself.

### `DELETE` /spaces/:id/rooms/:roomId — *Manage Rooms*

### `GET` /spaces/:id/bots — *Manage Space*

The space's bots, for the people who decide about them: `[{"bot_id", "granted", "approved_at", "approved_by", "asks", "new_asks", "about", "reports": [{"reason", "details", "created_at"}]}]`. `granted` is what its managed role holds, `asks` what its developer asks for now and `new_asks` what of that was not asked for when it was last approved here (all decimal strings). `asks`, `new_asks` and [`about`](#about-a-bot) are absent when the bot's instance does not say. To change what a bot may do, approve it again with `POST /oauth2/authorize`. A report never says who made it.

### `DELETE` /spaces/:id/bots/:botId/reports — *Manage Space*

Drops the reports about a bot. `204`; audit-logged as `bot_reports_dismiss`.

### `GET` /spaces/:id/audit-log — *Manage Space*

`?limit=` (≤100, default 50) `&before=<entry id>` `&action=<type>`, newest first. A page with fewer entries than `limit` is the last one, with or without `action`. Returns `{"entries": [{id, action_type, user_id, target_id, changes, reason, created_at}], "users": {…}}`. Bot installs are `action_type: "bot_add"` with the bot as target; `bot_blocked` (actor `0`, the reason in `reason`) is the instance's administrators blocking a bot, which removed it from the space, and `member_blocked` the same for a person from another instance. Webhooks and bridges log `webhook_create`, `webhook_update`, `webhook_delete`, `webhook_token_reset`, `bridge_create`, `bridge_update`, `bridge_delete`, `bridge_puppet_block`, `bridge_puppet_unblock` (target: the webhook, bridge or bridged user) and `bridge_consent_update` (the space's [bridge mode](#bridges-and-privacy)); a change made with a webhook's own token has actor `0` and `changes.via = "token"`. [Events](#events) log `event_create`, `event_update` and `event_delete`, with the title in `changes`.

### `POST` /spaces/:id/leave

Leave the space (the owner cannot; they transfer or delete it).

## Members

### The member object

```json
{
  "id": "2102223172425220096", "username": "turtle", "display_name": "Turtle", "avatar": "", "banner": "", "bio": "", "about_me": "", "pronouns": "",
  "bot": false, "public_flags": 0, "presence": { "status": "online" },
  "joined_at": "2026-10-13T12:00:00Z", "roles": ["2102226824779005952"],
  "nick": "Shell", "space_avatar": "https://cdn.your-instance.example/v1/spaces/members/…/avatar-….png",
  "space_banner": null, "space_about_me": null, "space_bio": null, "space_pronouns": null
}
```

`presence` is the member's [presence](#the-presence-object), including what they are playing. The user fields (`display_name`, `avatar`, `bio`, `about_me`, `pronouns`, …) are always the member's **global** profile. The six space-profile keys are their profile in this space only, and every member object carries all six, each a string or `null`: `nick` (max 32 characters), `space_avatar` and `space_banner` (image URLs, set only through the upload endpoints below), `space_about_me` (max 190 characters) and `space_bio` (max 8000), `space_pronouns` (max 40). Where one is set it replaces the global value inside this space - show `nick` instead of the display name, `space_avatar` instead of `avatar`, and so on. A space profile is visible to the space's members only, and it is deleted with the membership: leaving, a kick, a ban or the space's deletion removes it.

### `GET` /spaces/:id/members

Every member as a member object.

### `GET` /spaces/:id/members/:userId

One member as a member object; `@me` for yourself. You must be a member yourself (`403`), and `404` `member not found` means they are not one.

### `PATCH` /spaces/:id/members/:userId — *Change Nickname for your own, Manage Nicknames for others'*

Set part of a space profile: `nick`, `about_me`, `bio`, `pronouns`, `avatar`, `banner`. A key that is absent is left alone; `null` or `""` clears it; values are trimmed. Returns the updated member object and sends `SPACE_MEMBER_UPDATE`. A request that changes nothing returns `200` with no event.

- **Yourself** (`@me`): `nick` needs **Change Nickname** (on for `@everyone` by default) or **Manage Nicknames**; the other fields need only membership. `avatar` and `banner` accept only a clear (`null` or `""`) - set an image with the upload endpoints below.
- **Another member**, with **Manage Nicknames** and a highest role above theirs: `nick` (set or clear), and `null` (or `""`) for any of `avatar`, `banner`, `about_me`, `bio` and `pronouns`, which resets it to their global profile. A non-empty value for those five is `403` `only the member can change their own space avatar, banner, pronouns, about me or bio` (`code: "cannot_edit_member_profile"`). Only the owner can change the owner's nickname or profile, Administrators included: anyone else gets `403` `only the space owner can change the owner's nickname` when the request touches `nick`, and `403` `only the space owner can change the owner's space profile` when it only resets the other fields.

A moderator's nickname change is logged as `member_nick_update` (`changes.nick` with the old and new value) and a reset as `member_profile_reset` (`changes.fields`, the fields that were cleared). Changes to your own profile are never logged. In a space hosted on another instance the change is made there, where the space profile lives.

Errors: `400` `no fields to update`, `400` for a value over its limit or a nickname that is not on one line, `400` `avatar and banner must be uploaded, or cleared with null`, `403` `missing permission to change your nickname in this space`, `403` `only the space owner can change the owner's nickname`, `403` `only the space owner can change the owner's space profile`, `403` `only the member can change their own space avatar, banner, pronouns, about me or bio` (`code: "cannot_edit_member_profile"`), `403` `cannot manage a role or member at or above your own highest role`, `404` `member not found`, `409` `the space profile changed while saving; try again` (another write to the same image won the race; send it again).

### `POST` /spaces/:id/members/@me/avatar, `POST` /spaces/:id/members/@me/banner

Upload your own space avatar or banner: multipart `file`, png, jpg, gif or webp, within the same size limits as the global ones. Only membership is needed. Returns the member object with `space_avatar` / `space_banner` set; the image it replaces is deleted. To remove one, `PATCH` it to `null`.

Errors: `400` `missing file field`, `400` `invalid file size`, `400` `unsupported image type (use jpg, png, gif, or webp)`, `403` when you are not a member, `502` `could not store image`, `503` `file uploads are not configured` (the instance has no object storage set up).

### `DELETE` /spaces/:id/members/:userId — *Kick Members*

Kick. A kicked bot's managed role is removed with it.

### `PUT` /spaces/:id/members/:userId/roles — *Manage Roles*

`{"role_ids": ["…"]}` replaces the member's roles (`@everyone` is implied); `204`. As on Discord, only the **roles** decide, never the member's rank: you can change anyone's roles - your own, the space owner's, a member ranked above you - as long as every role you add or remove is below your own highest (the owner has no limit). Roles at or above it that the member already holds are kept whatever the list says, so leaving one out does not remove it. A bot's managed role can neither be given to anyone else nor taken from the bot.

Errors: `400` `unknown role id`, `400` `this role belongs to a bot and cannot be deleted or assigned`, `403` `missing permission`, `403` `cannot manage a role or member at or above your own highest role` (a role you add is at or above yours), `403` `not a member of this space`.

### `PUT` /spaces/:id/members/:userId/roles/:roleId, `DELETE` /spaces/:id/members/:userId/roles/:roleId — *Manage Roles*

Give a member one role, or take one away - Discord's Add / Remove Guild Member Role. `204`, also when they already have the role (or, for `DELETE`, do not), in which case nothing is written and no event is sent. Each is a single atomic change to the member's role set, so two bots giving out different roles to the same person at the same moment cannot undo each other; prefer these to the full-list `PUT` whenever you change one role. (That holds on every instance once the space's origin is up to date; in a space mirrored from an older origin, the change reaches the origin as a full-list write.) The same rules apply: the role must be below your own highest role, whatever the member's rank (the owner included), and a managed role is never assignable. Unlike the full-list `PUT`, which quietly keeps a role at or above yours, `DELETE` refuses to take one away (`403`). A change sends `SPACE_MEMBER_UPDATE` and is written to the audit log as `member_roles_update`.

Errors: `400` when `:roleId` is `@everyone` (every member always has it), `400` `this role belongs to a bot and cannot be deleted or assigned`, `403` `missing permission`, `403` `cannot manage a role or member at or above your own highest role`, `403` `not a member of this space` (the user is not in the space), `404` `role not found`.

### `PUT` /spaces/:id/members/:userId — *Create Invite; scope spaces.join on the token in the body*

Add a user who authorized your application with `spaces.join`: `{"access_token": "…"}`. `201` added, `204` already a member. See [OAuth2 › spaces.join](/docs/oauth2/#spaces-join-adding-users-to-a-space).

### Bans — *Ban Members*

`POST /spaces/:id/bans/:userId` `{"reason"?, "duration"?}` bans (and removes) the user - someone who has already left or been kicked can be banned too, so a live invite does not let them back in; `DELETE /spaces/:id/bans/:userId` lifts it; `GET /spaces/:id/bans` lists the bans (`user_id`, `reason`, `banned_by`, `created_at`, `expires_at`?) together with the profiles of the users involved. The owner cannot be kicked or banned, and you cannot act on someone whose highest role is at or above yours.

With a `duration`, in seconds from a minute to 366 days, the ban lifts itself: `expires_at` says when, no event announces it, and the person is not added back but can join again. Without one it stays until someone lifts it. Banning someone again replaces the ban, its end included. Errors: `400` `a temporary ban lasts between one minute and 366 days`.

A ban that has been appealed also carries `appeal`: `{"status": "open" | "denied", "text", "created_at", "decided_by"?, "decided_by_user"?, "decided_at"?}`. Accept an appeal by lifting the ban; `POST /spaces/:id/bans/:userId/appeal/deny` turns it down (`204`, or `409` `this ban has no open appeal`).

### Timeouts — *Time Out Members*

For a while, a member can only read. They keep View Room and Read Message History wherever they had them and lose everything else: sending, editing, reacting, using commands and buttons, threads, voice (they are taken out of a call at once) and any moderation. They can still delete their own messages, leave the space and answer its events. It ends by itself, and leaving and rejoining does not shorten it.

- `PUT /spaces/:id/members/:userId/timeout` `{"duration", "reason"?}`: `duration` in seconds, from a minute to 28 days, counted from now, also for someone who is timed out already. Returns `{"user_id", "until", "reason", "created_at", "by", "by_user"}`. 30 per minute.
- `DELETE /spaces/:id/members/:userId/timeout` ends it early, also for someone who has left. `204`.
- `GET /spaces/:id/timeouts` lists who is timed out now, in the same shape with `user`.

The person is told until when, not why or by whom: their own space objects (`READY`, `SPACE_CREATE`, `GET /spaces/:id`) carry `timed_out_until`, and [`SPACE_TIMEOUT_UPDATE`](/docs/gateway/#spaces-and-members) announces a change to them and to the members with this permission. Nobody else learns of it. The audit log records `member_timeout` and `member_timeout_end`, with `until` among the changes.

Errors: `400` `a timeout lasts between one minute and 28 days`, `400` `the instance hosting this space does not support this operation` (it runs an older version), `403` `missing permission`, `403` `administrators cannot be timed out`, `403` `cannot manage a role or member at or above your own highest role`, `409` `this member is not timed out`.

### Automod rules — *Manage Space*

A space's own rules on words and links, beside the fixed ones of `automod_flags`. The server checks every message and edit it can read, a bot's embeds and buttons included, before it is stored. Exempt are people with **Manage Messages** or **Administrator** and the owner, webhooks, and everything in an end-to-end encrypted room, which the server cannot read. Only people with this permission see the rules, and no event announces a change.

- `GET /spaces/:id/automod/rules` lists them.
- `POST /spaces/:id/automod/rules` adds one, `201`; 10 per space, 20 requests per minute.
- `PUT /spaces/:id/automod/rules/:ruleId` replaces one with the body, all of it.
- `DELETE /spaces/:id/automod/rules/:ruleId`. `204`.

```json
{ "id": "1234567890", "name": "Spam", "enabled": true, "kind": "words",
  "entries": ["spam", "free coins*"], "action": "block", "notice": "Read the rules first.",
  "exempt_roles": ["…"], "exempt_rooms": ["…"] }
```

| Field | |
| --- | --- |
| `kind` | `words` or `links` |
| `entries` | 1 to 500. **Words**: words and phrases of up to 60 characters, found as whole words; a `*` at the start or the end also takes the rest of the word. Case, accents, look-alike letters, digits for letters (`sp4m`), spaced-out letters (`s.p.a.m`) and stretched ones (`spaaaam`) are seen through. **Links**: domains, each with its subdomains |
| `allow_only` | Links: turns the list around, so that every link but these breaks the rule. Links to the instance itself are always allowed. `entries` may then be empty |
| `action` | `warn`: the message is sent and the sender gets a warning. `block`: it is refused. `timeout`: it is refused and the sender [timed out](#timeouts-time-out-members) for `timeout` seconds (60 to 2419200), for which you need **Time Out Members** too |
| `notice` | Up to 300 characters the sender is told, beside what broke the rule |
| `exempt_roles`, `exempt_rooms` | Up to 100 of each. A thread or post goes by its room |

Of several rules a message breaks, the one with the strongest action counts. A refusal is `400` `automod_blocked` with `rule` (`words` or `links`), the rule's `notice`, and `until` when it brought a timeout. A warning is `automod_warning` (`{"rule", "notice"}`) on the answer to the send or edit, which nobody else gets. Neither says which entry it was.

The [audit log](#get-spaces-id-audit-log-manage-space) has `automod_rule_create`, `automod_rule_update` and `automod_rule_delete` for the rules, with how many entries they have, and `automod_warn`, `automod_block` and `automod_timeout` (`user_id` `0`, `target_id` the sender) for what they did: changes hold the `rule`'s name, the entry it was a `match` for, the `room_id` and `until`, never the message. One person breaking one rule is logged at most once a minute, except for timeouts.

Errors: `400` with what is wrong with the rule, `400` `the instance hosting this space does not support this operation` (it runs an older version), `403` `missing permission`, `404` `automod rule not found`.

### Moderator notes — *Kick Members* or *Ban Members*

Private notes on a person, shared by the space's moderators. You can only read and write them on someone who ranks below you (or who is no longer a member), never on yourself or the owner. They stay when the person leaves or is banned, and are deleted with their account or the space. No gateway event announces them, and the audit log records `member_note_add` and `member_note_delete` without the text.

- `GET /spaces/:id/members/:userId/notes` lists them, oldest first: `[{"id", "text", "author_id", "author", "created_at", "deletable"}]`.
- `POST /spaces/:id/members/:userId/notes` `{"text"}` (1 to 1000 characters) adds one and returns it with `201`. A person can have 100 in a space.
- `DELETE /spaces/:id/members/:userId/notes/:noteId` deletes your own, or anyone's with *Manage Space*. `204`.
- `GET /spaces/:id/notes` returns how many each person has, `{"<user id>": 2}`, for the people whose notes you may read.

Errors: `400` `a note needs between 1 and 1000 characters`, `400` `this person already has the maximum of 100 notes`, `400` `the instance hosting this space does not support this operation` (it runs an older version), `403` `cannot manage a role or member at or above your own highest role`, `403` `only the note's author or someone with Manage Space can delete it`, `404` `note not found`.

### Your own ban

`GET /spaces/:ref/bans/@me` returns `{"banned": false}`, or `{"banned": true, "since", "until"?, "appeal"?: "open" | "denied", "appeal_at"?}`. `until` is when a ban with a duration ends. It never includes the moderators' reason. `POST /spaces/:ref/bans/@me/appeal` `{"text"}` (1 to 1000 characters) sends your appeal and returns the same object with `201`. A ban can be appealed once; the appeal goes away with the ban. 5 requests an hour.

`:ref` is the space's id, or `id@domain` (URL-encoded; the id it has on that instance, `federation.origin_id`) for a space another instance hosts.

Errors: `400` `an appeal needs between 1 and 1000 characters`, `400` `the instance hosting this space does not take ban appeals` (it runs an older version), `409` `you are not banned from this space`, `409` `you have already appealed this ban`.

## Roles

### The role object

```json
{ "id": "2105144670576185344", "name": "Docs Bot", "permissions": 8768, "position": 1, "color": 0, "hoist": false, "mentionable": false, "bot_id": "2105141069376131072", "created_at": "…", "updated_at": "…" }
```

`permissions` comes back as a JSON number (exact: every bit is below 2^53). **Send it as a decimal string** when you write it (`"permissions": "2147483648"`): a JSON number is read as the legacy 31-bit form and cannot set or clear Manage Webhooks (bit 31), Masquerade (bit 32), Manage Events (bit 33) or Time Out Members (bit 34) - see [Permissions › Writing permissions](/docs/permissions/#writing-permissions-send-a-string). The same goes for override `allow` / `deny`.

`position` orders roles: `@everyone` is always `0`, custom roles hold unique positions from `1` up, and higher outranks lower (see [Permissions › Hierarchy](/docs/permissions/#hierarchy)). `bot_id` is present on a **managed role** created by a bot install: the bot's user id.

### `GET` /spaces/:id/roles

Every role of the space, `@everyone` included. Any member may list them.

### `POST` /spaces/:id/roles — *Manage Roles*

`{"name", "permissions"?, "color"?, "hoist"?, "mentionable"?}`. You cannot grant permission bits you do not hold (`403`). The new role goes in at **position 1**, just above `@everyone` - as on Discord, and so that whoever created the role (a moderator, a bot) can manage it and give it out straight away. Only the unbroken run of roles directly above it moves up one to make room; roles above a gap in the positions keep theirs. Returns the role (`201`) with its position. Members get `SPACE_ROLE_CREATE`, and when roles moved up they arrive in one `SPACE_UPDATE` carrying `roles`. Read the new positions from the response and that event rather than working them out.

### `PATCH` /spaces/:id/roles — *Manage Roles*

Move several roles at once - Discord's Modify Guild Role Positions. The body is a list of `{"id", "position"}`:

```json
[{ "id": "2105144670576185344", "position": 5 }, { "id": "2105144670576185999", "position": 4 }]
```

Each listed role is placed at its `position` and every other role keeps its order around them: a listed role that lands on a taken position takes it, and the role there (and any above it in the way) moves up one. Two listed roles asking for the same position: the newer one goes lower. Positions stay unique. To reorder a block of roles without touching anything else, give them the positions they already hold, in the new order - the example swaps two roles that sit at 4 and 5.

1 to 250 entries, each id once, each an existing custom role of the space, each `position` from 1 to 2147483397; managed roles can be moved, `@everyone` cannot. Except for the owner, every listed role must be below your own highest role **and** so must every position you ask for - otherwise nothing is written. Returns `200` with every role of the space (the `GET` shape). Members get one `SPACE_UPDATE` carrying the full `roles` list. Each listed role whose position changed is written to the audit log (`role_update` with `changes.position`); roles pushed up along the way are not.

Errors: `400` for a malformed list - `invalid JSON` (not a list of `{"id", "position"}`), `invalid role id in list` (an `id` that is not a snowflake), `role positions must list from 1 to 250 roles, each once` (empty, more than 250 entries, a repeated id) - `400` `role position must be from 1 to 2147483397`, `400` `unknown role id` (a listed id that is not a role of the space), `400` `cannot move @everyone`, `403` `missing permission`, `403` `cannot manage a role or member at or above your own highest role`.

### `PATCH` /spaces/:id/roles/:roleId — *Manage Roles*

Any of the fields above plus `position`. `@everyone` can only have `permissions` changed; a role at or above your own highest is off limits. `position` (1 to 2147483397) **swaps** the role with the role holding that position, or, when no role holds it, puts the role there as sent; except for the owner it must be below your own highest role. When the move swapped another role, the space's roles arrive in one `SPACE_UPDATE` carrying `roles`. To reorder several roles, use [`PATCH /spaces/:id/roles`](#patch-spaces-id-roles-manage-roles) instead: one request, all or nothing.

### `DELETE` /spaces/:id/roles/:roleId — *Manage Roles*

Not `@everyone`, not a managed role, and except for the owner only a role below your own highest.

Errors for the role endpoints: `400` `role name must be 1-100 characters and not @everyone`, `400` `cannot rename or delete the @everyone role`, `400` `cannot move @everyone`, `400` `role position must be from 1 to 2147483397`, `400` `this role belongs to a bot and cannot be deleted or assigned`, `400` `a space can have at most 250 roles`, `403` `missing permission`, `403` `cannot grant permissions you do not have`, `403` `cannot manage a role or member at or above your own highest role`, `404` `role not found`.

### Room overrides — *Manage Roles*

- `GET /spaces/:id/rooms/:roomId/overrides` → `[{role_id, allow, deny}]`; `PUT …/overrides/:roleId` `{"allow", "deny"}`; `DELETE …/overrides/:roleId`.
- `GET /spaces/:id/rooms/:roomId/overrides/users` → `[{user_id, allow, deny}]`; `PUT …/overrides/users/:userId`; `DELETE …/overrides/users/:userId`.

Threads inherit overrides from their parent room. Setting a role or member override on a thread returns `400`. Only room-scoped bits are accepted (see [Permissions › Room overrides](/docs/permissions/#room-overrides)). Listing needs View on the room. Except for the space owner, callers may only change overrides for `@everyone`, roles below their highest role, and members who rank below them. This also applies when syncing to a Section would clear overrides. Deleting an override is bound by the same rule as writing one - removing a deny grants what the matching allow would - so you can only delete overrides whose bits you hold in that room (`403` otherwise).

## Invites

### `POST` /spaces/:id/invites — *Create Invite*

`{"max_age_seconds"?: 0…2592000, "max_uses"?: 0…1000}` (`0` = unlimited / never expires). Returns:

```json
{ "code": "k3Dx9qLm", "space_id": "…", "inviter_id": "…", "max_uses": 0, "current_uses": 0, "expires_at": "…", "created_at": "…" }
```

The invite link is `<web>/invite/<code>`.

### `GET` /spaces/:id/invites — *Manage Space*, `DELETE` /spaces/:id/invites/:code — *Manage Space*

### `PATCH` /spaces/:id/vanity-url — *Manage Space*

Only for spaces marked **official** by an instance administrator. `{"code": "my-space"}` sets a short link `<web>/invite/my-space` (2–32 lowercase letters, numbers or hyphens, starting and ending with a letter or number; some words are reserved); an empty code clears it. Returns the space object with `vanity_url_code`. The change is audit-logged (`vanity_update`) and announced with `SPACE_UPDATE`; unmarking a space official or deleting it clears the link. `409` if an invite or another space already uses the code.

### `GET` /spaces/invites/:code — *no auth*

Returns `space`, `inviter` (an object with `display_name`, or `null`) and `member_count`. For a space on another instance, `closed: true` means that it [lets nobody in](#which-instances-may-join) from the instance you asked. The instance can cache the count for 30 seconds. It checks that the invite is still valid on every request.

Use `POST /spaces/invites/:code/join` to join. Bots normally join through install links. Both endpoints accept a space's vanity code in place of an invite code. A vanity link is permanent, has no inviter and does not consume an invite.

### `GET` /spaces/:id/widget.json — *no auth*

Returns the space's `id`, `name`, `icon`, `description`, `member_count`, `presence_count` and `instant_invite`. The invite is a code or `null`. When a code is present, `invite_room_name` names the room. Invisible members count as offline. The instance can reuse the totals for 30 seconds and clients can cache the response for 60 seconds. A disabled widget and a missing space both return `404`.

## Emoji

### The emoji object

```json
{ "id": "…", "space_id": "…", "name": "party_blob", "url": "https://your-instance.example/cdn/v1/emojis/…/….png", "animated": false, "creator_id": "…", "created_at": "…", "updated_at": "…" }
```

Used in message text as `<:name:id>` (`<a:name:id>` when `animated`). A name is 2-32 letters, numbers or underscores, unique in its space ignoring case; surrounding colons are ignored. A space holds at most 50. Images are PNG, JPEG, GIF or WebP (judged by the file name's extension) up to 512 KB unless the instance changed it; a GIF is `animated`. Uploading, renaming and deleting need Manage Emojis (Manage Space or Administrator also do).

### `GET` /spaces/:id/emojis

The space's emoji (members only). `GET /emojis` lists the emoji of every space you are in; `GET /emojis/:emojiId` resolves one seen in a message from a space you may not be in.

### `POST` /spaces/:id/emojis — *Manage Emojis*

Multipart: `file` (the image) and `name`. Returns `201` with the emoji object. 10 per minute per account.

### `POST` /spaces/:id/emojis/bulk — *Manage Emojis*

Multipart: up to 10 `file` parts and as many `name` parts, paired in order (the first name is the first file's). Each image is checked and created exactly as by the single route - the same rules, one [`SPACE_EMOJI_CREATE`](/docs/gateway/#events) and one audit log entry per emoji - and one refusal does not stop the rest: the answer is `200` with a result per item, in request order:

```json
{
  "created": 1,
  "results": [
    { "index": 0, "name": "party_blob", "status": 201, "emoji": { "id": "…", "name": "party_blob", … } },
    { "index": 1, "name": "wave", "status": 400, "error": "an emoji with that name already exists in this space" }
  ]
}
```

Items past the space's free slots, and names already in the space or earlier in the same request, are refused without being uploaded. The whole request is refused (`400`) with no files, more than 10, or a different number of names than files, and (`403`) without the permission. 5 requests per minute per account, a budget separate from the single route's - enough to fill an empty space in a minute.

### `PATCH` /spaces/:id/emojis/:emojiId, `DELETE` /spaces/:id/emojis/:emojiId — *Manage Emojis*

`PATCH` takes `{"name"}`. Messages that used a deleted emoji show its `:name:` instead.

## Events

What a space has planned, and who is coming. An event in a room is visible to the people who can view that room, one at a link or a place to every member. It stays for 14 days after it ends, then it is deleted with its answers.

### The event object

```json
{ "id": "2135…", "space_id": "2105…", "creator_id": "2101…", "title": "Planting workshop", "description": "Bring **gloves**.", "start_at": "2027-01-14T19:00:00Z", "end_at": "2027-01-14T20:00:00Z", "timezone": "Europe/Paris", "recurrence": "weekly", "room_id": "2106…", "location": null, "cover": null, "capacity": 20, "on_discover": false, "going_count": 3, "interested_count": 1, "declined_count": 0, "created_at": "…", "updated_at": "…", "rsvp": { "status": "going", "remind_minutes": 60 } }
```

`recurrence` is `"weekly"` or `null`. `start_at` and `end_at` of a weekly event are its current occurrence, or the next one; it keeps its hour in `timezone` when the clocks change. An answer, and `capacity`, are for the whole series. Exactly one of `room_id` and `location` is set. `description` is formatted like a message. `rsvp` is your own answer, or `null`.

### `GET` /spaces/:id/events

The events you can see: those coming up and those of the last 14 days. 60 per minute.

### `POST` /spaces/:id/events — *Manage Events*

| Field | |
| --- | --- |
| `title` | Required, up to 100 characters |
| `start_at`, `end_at` | Required, RFC 3339. The end is in the future and after the start, which is at most two years ahead. An event lasts up to 31 days, a weekly one up to 7 |
| `room_id` or `location` | Required: a text, voice or forum room, or a link or place of up to 300 characters |
| `description` | Up to 2000 characters |
| `timezone` | An IANA name such as `Europe/Paris`; `UTC` when left out |
| `recurrence` | `"weekly"`, or `""` for once |
| `capacity` | How many can be going, 1 to 100000; `0` for no limit. Lowering the limit below the number already going returns `409` |
| `on_discover` | `true` shows the title and time on the space's Discover card, when the space is listed there and everyone can view the event's room. A card has up to three |

`201` with the event. A space can have 100 that are not over. 10 per minute.

### `PATCH` /spaces/:id/events/:eventId, `DELETE` /spaces/:id/events/:eventId — *Manage Events*

`PATCH` takes the fields to change and returns the event. Times given for a weekly event are its current occurrence, and the series goes on from there. Setting a `location` takes the event out of its room, and the other way round. `DELETE` answers `204`. Deleting a room deletes its events. 30 per minute.

`POST /spaces/:id/events/:eventId/cover` (multipart `file`: jpg, png, gif or webp) sets the picture and `DELETE` on the same path removes it; both return the event. 10 per minute.

### `PUT` /spaces/:id/events/:eventId/rsvp

`{"status": "going" | "interested" | "declined", "remind_minutes": null | 0 | 10 | 60 | 1440}` answers for you, `DELETE` takes the answer back; both return the event. The reminder is a private message from your instance's official account, that many minutes before each start. Nobody else sees that you asked for one, and for a space on another instance it stays on yours. Bots cannot answer (`403`). 30 per minute.

### `GET` /spaces/:id/events/:eventId/people

`?status=going|interested|declined`: `{"people": [<user>…], "next"}`. Pass `next` as `after` for the next page; it is `null` on the last. 60 per minute. Only people with Manage Events can list who declined (`403` otherwise). Everyone who can see the event can see the counts.

### `GET` /users/@me/events

The events you are going to or interested in, across your spaces, soonest first. 60 per minute.

Errors: `400` with what is wrong with a field, `400` `this space already has the maximum of 100 upcoming events`, `400` `the instance hosting this space does not support this operation` (it runs an older version), `404` `event not found`, `409` `this event is full`, `409` `this event is over`.

## Rooms

### `GET` /rooms

The account's private messages and group PMs.

### `GET` /rooms/:id

Any room the account can see, space rooms included - a space room is listed only when the account may view it. Space rooms carry `space_id`; every room carries `e2ee_enabled`.

### `POST` /rooms

Open a PM: `{"recipient_id": "…"}` (or `recipient_handle: "name"`), or a group: `{"name", "recipient_ids": [...]}`. Returns the room. PMs between people are end-to-end encrypted; a PM with a bot is plaintext (`e2ee_enabled: false`), a bot may start one only with someone who shares a space with it and allows PMs from bots, and bots are never in group PMs - see [Bots › Private messages](/docs/bots/#private-messages). A refusal is `403` with the reason.

A PM whose other account was [deleted](#deleted-accounts) keeps both participants - the other one as the `deleted` placeholder - so it never turns into a one-person room. It is read-only: messages answer `403` with `"code": "recipient_deleted"`.

### `POST` /rooms/:id/typing

Broadcast a typing indicator (rate limited to one per 5 s per room).

### `POST` /rooms/:id/ack

`{"last_read_message_id": "…"}` (or `{"message_id": "…"}`) advances the caller's read position up to that message. Older acknowledgements never move it backwards. A partial acknowledgement preserves the mention badge; the badge clears when the read position reaches the room's latest message. Mention totals are counter-based, so they remain conservative while reading older history rather than decreasing message by message.

Clients automatically acknowledge only messages visible in a focused app. Receiving a message in a selected room while the app is unfocused, hidden, or in the background does not mark it read, including when the app closes. Explicit **Mark as read** actions can acknowledge the room's latest message directly.

## Threads

A thread is a room of type `6` inside a text channel (Discord's model): started from a message - then it shares the message's id and the message carries `thread_id` - or on its own, public or private, with its own member list, an archive state that times out on its own, and a lock. Threads inherit the channel's permission overrides; four bits of their own apply (see [Permissions](/docs/permissions/)): Create Public Threads, Create Private Threads, Send Messages In Threads (Send Messages does not grant sending in a thread) and Manage Threads. Active threads the caller can see come in `READY.space_rooms` and `GET /spaces/:id/rooms` with a `thread` block: `{"archived", "archived_at", "locked", "private", "invitable", "auto_archive_minutes", "owner_id", "starter_message_id", "last_active_at", "message_count", "member_count", "joined"}`. Messages in a thread use the ordinary `/rooms/:thread_id/messages` endpoints.

### `POST` /rooms/:id/messages/:msg_id/threads — *Create Public Threads*

`{"name", "auto_archive_minutes"}` (60, 1440, 4320 or 10080; default 1440). `201` with the thread. The channel gets a `thread_created` system message.

### `POST` /rooms/:id/threads — *Create Public Threads, or Create Private Threads with `private`*

`{"name", "auto_archive_minutes", "private", "invitable"}`. A private thread starts with only its creator in it.

### `GET` /rooms/:id/thread, `PATCH` /rooms/:id/thread, `DELETE` /rooms/:id/thread

`PATCH` takes any of `{"name", "archived", "locked", "invitable", "auto_archive_minutes", "slowmode_seconds"}`. Name, archive state, auto-archive and invitable: Manage Threads or the thread's creator (unarchiving an unlocked thread: any member too). Lock and slowmode: Manage Threads. `DELETE`: Manage Threads. An archived thread only takes `archived: false` (a `locked` change may ride along); any other edit must unarchive in the same request or gets `400`. A message sent into an archived, unlocked thread unarchives it; a locked thread takes nothing from members without Manage Threads.

### Thread members

`GET /rooms/:id/thread-members` lists `[{"user_id", "joined_at", "user"}]`. `PUT` / `DELETE /rooms/:id/thread-members/@me` join and leave; `PUT` / `DELETE /rooms/:id/thread-members/:userId` add (any member of a public or invitable thread, else Manage Threads) and remove (Manage Threads or the creator). Posting in a thread, or being mentioned in one, joins it. Members are who gets unread and mention counts for the thread.

### `GET` /spaces/:id/threads/active, `GET` /rooms/:id/threads/archived

Every active thread in the space the caller can see, and a channel's archived threads (`?before=<RFC3339 archive time>&limit=`, newest first; private ones only for their members and Manage Threads holders). Both answer `{"threads": [...]}`, the archived list with `has_more`.

## Forum rooms

A forum (room type `7`, Discord's forum channel) holds no messages of its own: it holds **posts**, each a public thread (type `6`) whose `parent_id` is the forum, with a title, up to five tags, and its first message as its body. Everything in [Threads](#threads) applies to a post - archiving, locking, members, `/rooms/:post_id/messages` - and posts come in `READY.space_rooms` like other threads, with a `post` block: `{"tags": ["<tag id>", ...], "pinned"?: true}`. The forum carries its settings as `forum`:

```json
{
  "tags": [{"id": "…", "name": "Bug", "emoji": {"name": "🐛"}, "moderated": false}],
  "require_tag": false,
  "default_reaction": {"id": "<custom emoji id>"},
  "sort_order": 0,
  "layout": 1
}
```

At most 20 tags, names up to 50 characters and unique; an emoji is `{"id"}` (an emoji of this space) or `{"name"}` (a Unicode emoji). Send a tag without an `id` (or `"0"`) to create it; tags you leave out are deleted, and ids you keep stay on the posts that use them. `moderated` tags can only be applied or removed by someone with Manage Threads. `require_tag` makes every new post choose one. `default_reaction` is the reaction clients offer on each post. `sort_order` is `0` latest activity or `1` creation date; `layout` is `1` list or `2` gallery - both defaults the viewer may change. Errors: `too_many_forum_tags`, `invalid_forum_tag`, `invalid_forum_option`, `invalid_emoji`.

### `POST` /rooms/:id/posts — *Send Messages in the forum*

`{"name", "applied_tags"?: ["<tag id>"], "auto_archive_minutes"?}` (default 4320). `201` with the post; then send its body with `POST /rooms/:post_id/messages` like any message. The forum's slowmode limits how often one member may start a post (`429 slowmode`). Errors: `400 tag_required`, `too_many_tags`, `unknown_tag`; `403 moderated_tag`.

### `GET` /rooms/:id/posts

The forum's posts the caller can see, pinned post first: `?sort=activity|creation`, `?tags=<id>,<id>` (a post with any of them), `?q=` (title search), `?archived=true`, `?limit=` (max 50). When `has_more` is true, pass the response’s `next_before` as `?before=<cursor>` with the same sort and filters. URL-encode the cursor. It keeps the page boundary even if the last post disappears. Older clients can still pass the last post ID. Each entry in `posts` carries `message`, its first message with reactions, or `null`.

### Editing a post

`PATCH /rooms/:post_id/thread` also takes `applied_tags` (the post's creator or Manage Threads; moderated tags need Manage Threads) and `pinned` (Manage Threads; one pinned post per forum, so pinning one unpins the other, and archiving a post unpins it).

Sending, listing or pinning messages in a forum, link room or section answers `400 no_messages`.

## Messages

### `GET` /unfurl?url=…

Fetch preview metadata for an HTTP or HTTPS link. Requires authentication. 60 requests per minute.
The card's `url` is a navigation target. Load `image.url` and `icon` only when `media_proxied` is true.
These signed image addresses can be absolute or relative to the API base. When the proxy is disabled,
the card omits both. Older instances may return direct media addresses without that flag.
`has_video` indicates a video link. Open the source or load a supported provider only on user action.

### The message object

```json
{
  "id": "2105141783225700352",
  "room_id": "2102443061534523392",
  "sender_id": "2105141069376131072",
  "sender_device_id": "0",
  "plaintext": "pong from the bot",
  "ciphertext": "",
  "reply_to_id": "2105141774585434112",
  "mentions": ["2102223172425220096"],
  "mention_roles": [],
  "mention_everyone": false,
  "attachments": [ { "id": "…", "filename": "chart.png", "url": "https://…/cdn/…", "content_type": "image/png", "size": 48213, "width": 1280, "height": 720 } ],
  "embeds": [ { "type": "rich", "title": "Deploy finished", "color": 3066993, "image": { "url": "https://…/cdn/…/chart.png", "proxy_url": "https://…/cdn/…/chart.png", "width": 1280, "height": 720 } } ],
  "reactions": [ { "emoji": "👋", "count": 1, "me": false } ],
  "pinned": true,
  "pinned_at": "2026-10-06T01:12:00.000Z",
  "pinned_by": "2102223172425220096",
  "created_at": "2026-09-30T03:44:47.421Z",
  "updated_at": "2026-09-30T03:44:47.421Z"
}
```

`mention_everyone` is `true` for `@everyone` and `@here` alike. A message that says only `@here` also carries `"mention_here": true`: it notified the members who were online when it was sent (online, idle or do not disturb - an invisible member counts as offline), plus anyone it names. In an end-to-end encrypted room the server cannot read the text, so the sender's client sends `mention_here` with `mention_everyone`, the way it declares its other mentions.

A message a [webhook](#webhooks) posted also carries:

```json
{
  "sender_id": "2106000000000000001",
  "webhook_id": "2106000000000000001",
  "masquerade": { "kind": "webhook", "name": "CI", "avatar": "https://your-instance.example/api/media/v1/external/…" },
  "author": { "id": "2106000000000000001", "username": "CI", "display_name": "CI", "avatar": "…", "bot": true, "webhook": true }
}
```

`sender_id` is then the webhook's id, not a user: there is no account to look up, message or mention. Show the message as `masquerade.name` with `masquerade.avatar` (the name and avatar it was posted under - renaming the webhook later does not change it; with no avatar, pick the [default avatar](#default-avatars) from `webhook_id`), and keep `author` - a compatibility copy with `bot: true` - out of any cache of users keyed by id: one webhook posts under many names.

A bot's message that answers a [command](/docs/commands/) carries `interaction`: `{"id", "type", "name", "user_id", "user"}`, who used which command (`name` includes the subcommand).

A message a [bridge](#bridges) posted as a bridged user carries a `bridge` masquerade:

```json
{
  "sender_id": "2105141069376131072",
  "webhook_id": "2107000000000000009",
  "masquerade": {
    "kind": "bridge",
    "name": "Alice",
    "avatar": "https://your-instance.example/api/media/v1/external/…",
    "colour": 15158332,
    "bridge": {
      "id": "2107000000000000009",
      "name": "Discord #general",
      "platform": "discord",
      "platform_name": null,
      "puppet_id": "2107000000000000077",
      "external_bot": false,
      "profile_url": null
    },
    "lookalike": { "id": "2101000000000000042", "username": "alice" },
    "via": { "id": "2105141069376131072", "username": "strife", "display_name": "Strife", "avatar": "…", "bot": true }
  },
  "author": { "id": "2107000000000000077", "username": "Alice", "display_name": "Alice", "avatar": "…", "bot": true, "webhook": true }
}
```

`sender_id` is the bot that drives the bridge (`via`, its public user object); the person shown is someone on another platform, identified here only by `bridge.puppet_id` - a stable id per bridged user, never their id on that platform. Render it as `masquerade.name` followed by a platform tag (`DISCORD`, `MATRIX`, …, or `platform_name` for `other`) so it cannot pass for a member, with `masquerade.avatar` or the [default avatar](#default-avatars) picked from `puppet_id`. `colour` (0xRRGGBB) is present only when the bridge allows name colours, `profile_url` only when it shows profile links, and `lookalike` when a member of the space has the same name (say "Not the Strafe account @alice"). Two consecutive messages are the same author only when `webhook_id` and `puppet_id` match. As with webhooks, keep `author` out of user caches.

A published copy of an [announcement room](#announcement-rooms)'s message is posted by the following room's follower webhook. Its masquerade has `kind: "follow"`: `name` and `avatar` are the source space's, `via.webhook.name` is the source room (`"#news"`); show it with a tag saying it was published from there. It carries `flags: 2` and `message_reference: {"type": 0, "space_id", "room_id", "message_id"}` naming the original (with a `domain` when the original is on another instance and the ids are that instance's). A room that starts following gets a `room_followed` system notice, `system_payload` `{"actor_id", "space_name", "room_name"}`.

A [forward](#forwarding-messages) has no text of its own: `flags: 16384`, `message_reference: {"type": 1, "space_id"?, "room_id", "message_id"}` naming the source, and `message_snapshots: [{"message": {"content", "attachments", "embeds", "timestamp", "edited_timestamp", "flags"}}]` - a copy of the source as it was, with no author.

A bridge's arrival and removal leave a system notice in the room: `system_type` `bridge_created` or `bridge_deleted`, `system_payload` `{"bridge_id", "bridge_name", "platform", "platform_name"?, "remote_name"?, "driver_id", "driver_name", "actor_id"}`. `actor_id` is present whenever someone acted, the driving bot included: when it equals `driver_id` the bot did it itself ("Strife bridged this room"), otherwise a person did it through the bot. `driver_name` is left out once the bot's account is deleted.

`plaintext` is present in plain rooms; encrypted rooms carry `ciphertext` instead, except for a bot's answer to a command or button, which is `plaintext` there too: show that it is not encrypted. `embeds` is always an array - a bot's rich embeds, empty when there are none; load their pictures from `proxy_url` / `proxy_icon_url` ([Embeds](/docs/embeds/#receiving-embeds)). `components` is likewise always an array: the [buttons and menus](/docs/commands/#buttons-and-menus) a bot put on it. `reactions` is included when fetching messages, not in gateway events; gateway events add `space_id` for a room in a space. `pinned`, `pinned_at` and `pinned_by` are present while the message is pinned in its room. Deleted messages keep their id with a `deleted_at`. System notices have `sender_id: "0"`, a `system_type` (`space_member_join`, `space_member_leave`, `space_birthday`, …) and a `system_payload`. `space_birthday` is posted once a day in the space's `birthday_channel_id` for each opted-in member whose birthday is that day (UTC); its payload is `{"user_id": "…", "message": "…"}`, with `message` being the space's `birthday_message` (possibly empty, meaning use the default greeting).

### `GET` /rooms/:id/messages

`?limit=` (default 50, ≤100) `&before=<message id>` for older history. Newest first. Use `after=<message id>` for newer history or `around=<message id>` for a window centred on that message. Both return the oldest message first. The target counts towards the limit when present. Needs **View Room** and **Read Message History** in the room.

In a space hosted on another instance, that instance answers this, `GET /rooms/:id/messages/:msg_id` and search. Its refusal reaches you with its status and fields, and this instance's own copy is served only when it cannot be reached; with no copy to serve, the answer is `502`.

### `GET` /rooms/:id/messages/:msg_id

### `POST` /rooms/:id/messages — *Send Messages*

See [Bots › Sending messages](/docs/bots/#sending-messages). `201` with the message. `embeds` (bots only, plain rooms only) also needs **Embed Links** in a space room; the object and its errors are on the [Embeds](/docs/embeds/) page. `components` (bots only, plain rooms only) are [buttons and menus](/docs/commands/#buttons-and-menus), beside a text, embed or file. In a PM whose other account was deleted: `403` `this account no longer exists` (`code: "recipient_deleted"`); in one with an account of another instance that this instance's administrators have blocked: `403` `this instance has blocked that account` (`code: "recipient_suspended"`).

With `reply_to_id`, `"reply_mention": true` also mentions the author of the message replied to, without a `<@id>` in the text: their id is in `mentions`, and they are notified as for any mention. Left out, a reply mentions nobody. It works in encrypted rooms too, and does nothing when the author is you, a webhook or a bridged user.

### Forwarding messages

`POST /rooms/:id/messages` with `{"message_reference": {"type": 1, "room_id": "…", "message_id": "…"}}` (Discord's `channel_id` is accepted) and nothing else: no text, files, embeds or `reply_to_id` (`400` `forward_with_content` - send a comment as its own message). The server reads the source as you (**View Room** and **Read Message History** there) and copies it into `message_snapshots`: its text with mentions written out as names (`@alice`, `@moderators`, `#news`), so nothing in the copy pings or resolves anyone, its files and embeds, and when it was written and last edited - never who wrote it. Forwarding a forward copies its snapshot and keeps pointing at the original. The target needs **Send Messages**, plus **Attach Files** for files and **Embed Links** for embeds. A forward cannot be edited (`400` `forward_edit`), and is not updated when the source changes. Files are not copied: deleting the source deletes them.

End-to-end encryption: a source in an encrypted room can only be forwarded into an encrypted room (`403` `forward_from_encrypted`), a bot's answer to a command excepted, and into an encrypted room the server builds nothing (`400` `forward_encrypted_target`) - the client puts the copy inside the ciphertext as `forward`, `{"content", "attachments", "embeds", "timestamp", "edited_timestamp", "source": {"room_id", "message_id", "space_id"}}`, which the server never sees. Other errors: `400` `forward_source` (a system notice, a deleted or empty message), `400` `invalid_message_reference` (any `type` but 1).

### `PATCH` /rooms/:id/messages/:msg_id

`{"plaintext": "…"}` - own messages only. A bot may also send `"embeds"`: a list replaces its embeds, `[]` or `null` removes them, and leaving the key out keeps them; `{"embeds": […]}` alone leaves the text as it is ([Embeds › Editing](/docs/embeds/#editing)). `"components"` works the same way.

Who the message mentions follows its new text, by the rules a send is held to: an `@everyone` needs **Mention Everyone**, a role must be mentionable, and automod's limit on mentions applies when an edit names more than before. What the message already mentioned stays allowed, and so does the ping of a reply. Nobody is sent a notification for an edit, but the mention badge of those who have not read the message yet goes up or down with it ([`MESSAGE_MENTION_UPDATE`](/docs/gateway/#events)), and someone named in a thread joins it.

In an end-to-end encrypted room the server cannot read the text, so the edit says who it mentions beside its `ciphertext`: `mentions`, `mention_roles`, `mention_everyone` and `mention_here`, as when sending. `"mentions": []` says nobody; without `mentions` the message goes on mentioning whom it did.

#### Edit history

`GET /rooms/:id/messages/:msg_id/edits` — *own, or Manage Messages*

```json
{ "items": [{ "content": "Boats leave at eight.", "written_at": "2026-12-28T20:06:11.204Z" }], "kept_days": 30 }
```

What a message said before each edit, newest first, without what it says now. A space keeps this only while its `edit_history` is on; it is off unless someone with **Manage Space** turns it on, and clients tell people so when they edit. Only the text is kept, of messages by people, bots and webhooks in rooms that are not encrypted, for 30 days after it was replaced. A message has at most 20 earlier versions: past that the oldest make room, except the first. Messages a bridge posted are left out.

A webhook's message needs **Manage Messages**. `400` `no_edit_history` where nothing is kept, private messages and encrypted rooms included; `403` for anyone else. Deleting the message, its room or its space, encrypting the room and turning the setting off all delete the versions at once. They are not sent in any event.

### `DELETE` /rooms/:id/messages/:msg_id — *own, or Manage Messages*

### `GET` /rooms/:id/messages/search

`?q=<text>` `&has=link|file|image|video|audio` `&limit=`. Plain rooms only. `GET /spaces/:id/messages/search` searches every plain room of a space the caller can read.

### Reactions — *Add Reactions*

`PUT` / `DELETE` /rooms/:id/messages/:msg_id/reactions/:emoji, `GET …/reactions/:emoji` (who reacted; a bridged user's entry adds `puppet: {"bridge_id", "puppet_id", "platform", "platform_name"}`, `platform_name` being the label for their tag - show them as a bridged user, never look them up as a member). `:emoji` is a URL-encoded unicode emoji or `custom:<id>`. Custom emoji from other spaces need **Use External Emojis**.

### Pins — *Manage Messages in a space room; anyone in a PM or group*

`PUT` / `DELETE` /rooms/:id/messages/:msg_id/pin pin or unpin a message for everyone in the room (`204`, idempotent). A room holds at most 50 pins. Pinning posts a `message_pinned` system message whose `system_payload` names `actor_id` and `message_id`; every change fires [`ROOM_PINS_UPDATE`](/docs/gateway/#events). Deleting a message drops its pin.

`GET` /rooms/:id/pins — the room's pinned messages, newest pin first: `{"items": [{"pinned_at", "pinned_by", "message": {…}}], "has_more": false}`. Needs **View Room** and **Read Message History**.

### Age-restricted rooms and spaces

An instance has these only if its operator turned them on (`AGE_RESTRICTED_ROOMS=true`; `features.age_restricted` on `GET /`). Where they are off, nobody is shown such a room, those of spaces hosted elsewhere included, nobody can join a marked space, and nothing can be marked: `403` `this instance does not show age-restricted rooms or spaces`. Removing a mark is still allowed.

A room or a space with `age_restricted: true` is for people aged 18 and over. In a marked space every room is, and a thread is when its room is; those do not carry the field themselves. Set it when creating a room or with `PATCH` on the room (**Manage Rooms**) or the space (**Manage Space**). It appears on a room only while it is set, and always in `SPACE_ROOM_UPDATE`.

To someone whose account says they are younger, such a room does not exist: it is not listed, sends them no events or mentions, and answers as a room they cannot view does, whatever their roles, the owner included. They get `SPACE_ROOM_DELETE` when a room they could see is marked, and `SPACE_ROOM_CREATE` when the mark is removed. They cannot join a marked space (`403` `this is for people aged 18 and over`), though members already in it stay, nor set or remove the mark (`403` `only someone aged 18 or over can change an age restriction`). Your own `/users/@me` and `READY` have `underage`, which nobody else is told, a space's managers and bots included. A bot is never too young.

Clients ask before opening the first such room of a space. The API does not: that they are shown one means they may see it.

An age-restricted [announcement room](#announcement-rooms) cannot be followed, and nothing in it can be published (`403`, code `age_restricted`): the copies would reach people it is kept from. A marked space is left out of Discover unless you ask with `GET /discover/spaces?age_restricted=true`, which does nothing for someone under 18, and it is never listed on other instances.

### Spoiler rooms

A room with `spoiler: true` may give something away: the end of a film, the answer to a puzzle. Set it when creating the room or with `PATCH` (**Manage Rooms**). Clients show the room's name and topic and ask before opening it, once for each room, and show nothing said in it until then: not in search, not in a notification. Its threads follow it without carrying the field.

It keeps nobody out, and the API treats the room as any other. If your bot repeats messages elsewhere, leave a spoiler room's out. It is not a substitute for `age_restricted`.

### Message retention

A space or a room can delete its messages by itself once they are old enough. Nothing is deleted unless someone sets it.

| `retention_days` | On a space (**Manage Space**) | On a text or voice room (**Manage Rooms**) |
|---|---|---|
| `0` | Messages are kept. The default | Follows the space. The default |
| `1`-`3650` | Its rooms delete messages older than this many days, unless they say otherwise | This room does, whatever the space says |
| `-1` | Not allowed | Messages are kept, whatever the space says |

A thread follows its room and has no setting of its own. It applies to every kind of message, in encrypted rooms too. What stays: **pinned messages**, until they are unpinned, everything in a **forum**, and private messages, which have no such setting. On a room the field is left out while it is `0`, except in `SPACE_ROOM_UPDATE`. Each change is in the audit log.

**Nothing is deleted in the first 24 hours after a change** to the space's or the room's setting, so a mistake can be undone. After that, messages that were old already go as well. The server looks every few minutes and works through a long history slowly, about 1,000 messages of a space at a time, so clearing a busy room for the first time can take days.

An expired message is deleted like any other, with its files, its earlier versions and any copies it was [published](#announcement-rooms) as. Each sends `MESSAGE_DELETE` with `expired: true` (left out on instances the space is not hosted on), which tells a bot that logs deletions that nobody did it. A [bridge](#bridges) is not told: what is on the other platform is left alone.

### Announcement rooms

A space text room with `announcement: true` (set with [`PATCH /spaces/:id/rooms/:roomId`](#patch-spacesidroomsroomid--manage-rooms)) can be followed from other spaces, and its messages reach them only when someone publishes them - Discord's announcement channels. An announcement room is never end-to-end encrypted: turning either on while the other is answers `409` `announcement_encrypted`.

`POST /rooms/:id/followers` `{"webhook_room_id": "…"}` (`webhook_channel_id` is accepted) - follow the room into one of your rooms: you must be able to see the announcement room, and need **Manage Webhooks** in the target, a plain text room of a space hosted on this instance (`409` `managed_on_origin` otherwise; `409` `already_following`, `409` `webhook_limit`). It makes a [follower webhook](#the-webhook-object) (`type: 2`) there and returns `{"room_id", "webhook_id"}`. To unfollow, delete that webhook.

`POST /rooms/:id/messages/:msg_id/crosspost` - publish a message to every room following this one. Your own message needs **Send Messages**, anyone else's (a webhook's too) **Manage Messages**. Returns the message with `flags: 1`; publishing it again sends nothing more. A room publishes at most 10 messages an hour (`429` `publish_rate_limited`). Each following room gets a copy (see [the message object](#the-message-object)) that pings nobody. Editing the original edits every copy and deleting it deletes them - unlike Discord, where copies stay. Turning `announcement` off, or deleting the room or its space, removes every follower webhook.

In a space hosted on another instance, publishing is done there; following such a room into a room here registers the follow with that instance.

### `POST` /rooms/:id/attachments — *Send Messages*

`multipart/form-data` with `file` and optional `width`/`height`. Returns the attachment record; reference its `id` in a message within the same room. Size limit per the instance's configuration (25 MB on a default deployment).

## Webhooks

A webhook posts into one room through a secret URL - an incoming webhook, compatible with Discord's: a tool that posts to a Discord webhook (a CI job, a monitor, a GitHub Action) works by changing the host. Someone with **Manage Webhooks** in the room makes one; anything that holds its token can post. Webhook messages show the name and avatar the request gave, with a **WEBHOOK** tag, and nothing else a person has (no profile, PMs, roles or reactions of its own).

Webhooks live in a space's text rooms (and a voice room's text), **never in an end-to-end encrypted room**: creating one there is `409 room_encrypted`, and turning encryption on in a room disables its webhooks (`disabled_reason: "encrypted"`; executing then answers `403 room_encrypted`) until it is turned off again. Never in PMs or group PMs.

### The webhook object

```json
{
  "id": "2106000000000000001",
  "type": 1,
  "space_id": "2102443061534523000",
  "room_id": "2102443061534523392",
  "name": "CI",
  "avatar": "https://your-instance.example/cdn/v1/webhooks/2106…/a1b2c3.png",
  "application_id": null,
  "creator": { "id": "…", "username": "sam", "display_name": "Sam", "avatar": "…" },
  "mass_mentions": false,
  "disabled_reason": null,
  "created_at": "2026-11-17T12:00:00Z",
  "last_used_at": "2026-11-17T12:05:00Z",
  "token": "swh_…",
  "url": "https://your-instance.example/api/webhooks/2106000000000000001/swh_…"
}
```

- `type` `1` is an incoming webhook (Discord's type 1).
- `token` and `url` come back **only** from create and from a token reset - never from a list or a get (Discord returns them forever; Strafe does not). Store the URL when you get it; if you lose it, reset it.
- `application_id` is set when a bot made it: that bot may manage it without Manage Webhooks, and execute it with its own bot token.
- `creator` is left out of answers to token-authenticated requests.
- `mass_mentions`: whether the webhook may ping `@everyone`, `@here` and roles at all. Off by default, and only someone with **Mention @everyone** in the room can turn it on (it then reaches the space's members on other instances too) - stricter than Discord, where a leaked webhook URL is a mass-ping weapon.
- Tokens start with `swh_`, so secret scanners can spot one that leaked.

### Managing webhooks

All of these take a session or a bot token (not an OAuth2 access token); mutations take an optional `reason` for the [audit log](#get-spaces-id-audit-log-manage-space) and fire [`WEBHOOKS_UPDATE`](/docs/gateway/#rooms) to the room's viewers.

| Method + path | Who | Body / answer |
| --- | --- | --- |
| `POST /rooms/:id/webhooks` | Manage Webhooks in the room | `{"name", "avatar"?, "mass_mentions"?, "reason"?}` → `201`, the webhook **with `token` and `url`** |
| `GET /rooms/:id/webhooks` | Manage Webhooks in the room | the room's webhooks (no tokens) |
| `GET /spaces/:id/webhooks` | Manage Webhooks somewhere in the space | the webhooks of the rooms where you have it |
| `GET /webhooks/:id` | Manage Webhooks in its room, or its owning bot | the webhook |
| `PATCH /webhooks/:id` | as above | `{"name"?, "avatar"?, "room_id"?, "mass_mentions"?, "reason"?}`. `room_id` moves it to another plaintext room of the same space (Manage Webhooks in both); `avatar: null` clears it |
| `DELETE /webhooks/:id` | as above | `204` |
| `POST /webhooks/:id/token` | as above | `200`, the webhook with a **new** `token` and `url`; the old one stops working at once |
| `GET /webhooks/:id/:token` | the token | the webhook, without `creator` |
| `PATCH /webhooks/:id/:token` | the token | `{"name"?, "avatar"?}` only |
| `DELETE /webhooks/:id/:token` | the token | `204` - so whoever finds a leaked URL can kill it |

`name` is 1-80 characters. It cannot be a reserved name (`Strafe`, `system`, `everyone`, `admin`, `moderator`, …, and the instance's official account), the name of one of the space's owner or moderators, or the name of a role in the space (`400 invalid_name` with a `reason`: `empty`, `length`, `characters`, `reserved`, `staff`, `role`). Names are compared ignoring case, width, accents, invisible characters and letters of other scripts that look like Latin ones (a Cyrillic `а` counts as `a`); control characters, line breaks and bidi embedding/override/isolate controls are refused (`characters`). The same rule applies to a message's `username`. `avatar` is a `data:image/png|jpeg|gif|webp;base64,…` URI (Discord's form) within the avatar size limit (`400 invalid_avatar` otherwise).

At most 15 webhooks per room and 200 per space (`409 webhook_limit` with `max`); an instance can change both (`WEBHOOKS_PER_ROOM`, `WEBHOOKS_PER_SPACE`).

A **follower webhook** (`type: 2`) is a follow of an [announcement room](#announcement-rooms), made with `POST /rooms/:id/followers`. It is listed with the room's webhooks and adds `source: {"label": "Space #room", "space_id", "room_id", "domain"?}` (the ids as the instance hosting the announcement room names them). It has no token: it cannot be executed, its token cannot be reset (`400 unsupported_field`), it cannot move to another room or ping anyone, and deleting it is unfollowing. Followers count toward the limits above.

### Executing a webhook

`POST /webhooks/:id` with the header `Authorization: Webhook <token>` - preferred, since it keeps the token out of URLs and logs - or `POST /webhooks/:id/:token`, Discord's form. The owning application's bot may also use `Authorization: Bot <token>`. No session, no CORS.

Query parameters:

| Parameter | Meaning |
| --- | --- |
| `wait` | `false` (default): answer `204` without the message, as Discord does. `true`: answer `200` with the [message](#the-message-object) |
| `thread_id` | Post into a public thread of the webhook's room. An archived thread is unarchived. A locked one returns `403 thread_locked`. Private threads and threads elsewhere return `400 thread_not_in_room` for all webhook message operations. |

The body is JSON, or `multipart/form-data` with a `payload_json` part and `files[0]`, `files[1]`, … parts (Discord's form):

| Field | Notes |
| --- | --- |
| `content` | Up to 4000 characters. Mentions in it are parsed by the server, then filtered by `allowed_mentions` |
| `username` | Show the message under this name instead of the webhook's (1-80, the name rules above) |
| `avatar_url` | Show it with this picture: an `https://` URL up to 512 characters, or `attachment://<filename>` of a file in the same request. Readers load it through the instance's image proxy, never from your server |
| `embeds` | Up to 10 [embeds](/docs/embeds/), with the same limits as a bot's. A webhook needs no Embed Links bit |
| `allowed_mentions` | Discord's object: `{"parse": ["users", "roles", "everyone"], "users": [ids], "roles": [ids], "replied_user": false}`. `parse` lists the kinds that notify; `users` / `roles` whitelist ids (up to 100 each; naming a kind in `parse` and listing ids for it is `400 invalid_allowed_mentions`). Leaving it out means all three kinds; `{}` notifies nobody. On top of it, `everyone` and `roles` notify only when the webhook has `mass_mentions`. A mention that does not notify stays in the text |
| `files[n]`, `attachments` | Uploads, stored like any room upload (same per-file limit), up to 10 |
| `flags` | `4096` (SUPPRESS_NOTIFICATIONS: no mention badges, no push; the message carries it in its `flags`) and `4` (SUPPRESS_EMBEDS, accepted and ignored - link previews are drawn by clients). Anything else is `400 unsupported_field` |
| `tts`, `components` | Accepted and ignored |
| `poll`, `thread_name`, `applied_tags` | `400 unsupported_field` (no polls; a webhook cannot start a forum post) |

At least one of `content`, `embeds` or a file (`400 empty_message`). A webhook is the room manager's own integration, so - as on Discord - it skips slowmode, verification levels and automod; it still cannot post into an encrypted room.

```sh
# Preferred: the token in a header
curl -X POST "https://your-instance.example/api/webhooks/$WEBHOOK_ID?wait=true" \
  -H "Authorization: Webhook $WEBHOOK_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"content": "Build #42 passed", "username": "CI", "allowed_mentions": {"parse": []}}'

# Discord's form: the whole URL, as Discord tools expect it
curl -X POST "$WEBHOOK_URL" -H "Content-Type: application/json" -d '{"content": "Deploy finished"}'

# A file, with an embed that shows it
curl -X POST "https://your-instance.example/api/webhooks/$WEBHOOK_ID" \
  -H "Authorization: Webhook $WEBHOOK_TOKEN" \
  -F 'payload_json={"embeds": [{"title": "Coverage", "image": {"url": "attachment://coverage.png"}}]}' \
  -F 'files[0]=@coverage.png'
```

In a GitHub Actions workflow, keep the URL in a repository secret:

```yaml
- name: Tell the room
  if: always()
  run: |
    curl -sS -X POST "${{ secrets.STRAFE_WEBHOOK_URL }}" \
      -H "Content-Type: application/json" \
      -d "{\"content\": \"${{ github.workflow }} on ${{ github.ref_name }}: ${{ job.status }}\", \"allowed_mentions\": {\"parse\": []}}"
```

### GitHub repository webhooks

A GitHub repository or organization webhook can post straight into a room. In GitHub's webhook settings, paste the webhook's URL as the **Payload URL**, as it is or with `/github` on the end (`POST /webhooks/:id/:token/github`, Discord's form). Either content type works. A request that carries GitHub's `X-GitHub-Event` header is read as a GitHub delivery, and each event becomes one embed under the webhook's name and avatar, which never pings anyone.

| Event | Posted |
| --- | --- |
| `push` | New commits (up to five listed). A push with no commits is not posted |
| `pull_request` | Opened, closed, merged, reopened, ready for review |
| `pull_request_review`, `pull_request_review_comment` | Approvals, requested changes, reviews with text, review comments |
| `issues`, `issue_comment`, `commit_comment` | Issues opened, closed and reopened, and new comments |
| `discussion`, `discussion_comment` | New discussions and comments |
| `release` | Published releases and pre-releases |
| `create`, `delete` | Branches and tags |
| `workflow_run` | Every finished workflow run with its result (skipped runs are not posted) |
| `check_run` | Failed, timed-out and action-needed checks only. There is one per CI job, so `workflow_run` is the one to subscribe to for every result |
| `fork`, `watch`, `member`, `public` | Forks, stars, new collaborators, a repository made public |

Any other event, and the parts of these that are not posted, is answered `200 {"posted": false, "event", "reason"}`, so GitHub's delivery log says why nothing appeared. A `ping` is answered the same way. A wrong token is `401` as usual. GitHub's `X-Hub-Signature-256` is not checked: the token in the URL is the credential, so leave GitHub's *Secret* empty or set it to anything.

### A webhook's own messages

| Method + path | Notes |
| --- | --- |
| `GET /webhooks/:id/:token/messages/:message_id` | Only a message this webhook posted (`404 unknown_message` otherwise); `thread_id` for one in a thread |
| `PATCH /webhooks/:id/:token/messages/:message_id` | `content`, `embeds`, `allowed_mentions`, `attachments` (the files to keep) and new `files[n]`. Mentions are parsed and filtered again; badges follow, and nobody is notified. Fires `MESSAGE_UPDATE` |
| `DELETE /webhooks/:id/:token/messages/:message_id` | `204`, `MESSAGE_DELETE` |

All three also work as `/webhooks/:id/messages/:message_id` with `Authorization: Webhook <token>`. Moderators delete webhook messages with the ordinary [delete](#delete-rooms-id-messages-msg-id-own-or-manage-messages) (Manage Messages).

### Webhook errors and limits

| Status | `code` | When |
| --- | --- | --- |
| `400` | `invalid_name` (+`reason`), `invalid_avatar`, `invalid_allowed_mentions`, `unsupported_field` (+`field`), `empty_message`, `invalid_embed` (+`path`), `thread_not_in_room` | The request |
| `401` | `invalid_webhook_token` | A wrong or reset token. Limited to 30 failures a minute per address |
| `403` | `missing_permissions` (+`permission`), `room_encrypted`, `thread_locked` | |
| `404` | `unknown_webhook`, `unknown_message` | |
| `409` | `webhook_limit` (+`max`), `room_encrypted` | Creating |
| `429` | `rate_limited` (+`retry_after` in seconds, `scope`: `webhook` or `room`) | Executes: 5 per 2 seconds per webhook, and 30 per 10 seconds per room shared by every webhook in it. Edits and deletes: 30 per minute per webhook |

Treat a webhook URL like a password. If one leaks - a screenshot, a public repository, a log - reset it (`POST /webhooks/:id/token`) or delete it; anyone holding it can post as the webhook, edit and delete its messages, rename it, or delete it.

## Bridges

A bridge connects a room to a room on another platform - Discord, Matrix, IRC, Telegram, Slack, XMPP, Revolt or another one. A **bot** drives it: it posts what people say over there into the room as **bridged users**, and reads the room's messages back from a filtered [feed](/docs/gateway/#bridge-feed) to post them on the other side. This is Strafe's take on Revolt's *masquerade* (a per-message name, avatar and colour), made strictly for bridging: a bridged message always relays something that exists elsewhere (an external user id and message id), always shows its platform tag and its real sender, can never ping `@everyone` or roles, and never exists in an end-to-end encrypted room. There is no masquerade on an ordinary message.

The server does the bookkeeping a bridge used to need its own database for: the external-id ↔ Strafe-message map (so you edit, delete, reply and react by the other platform's ids, and retries are idempotent), the room's rules applied to each bridged user, moderator blocks, loop prevention and people's consent.

Bridges live in a space's text rooms (type `3`), not in threads, voice rooms or encrypted rooms. Token-driven bridges (bridge software with no bot account) are not available yet: today every bridge is driven by the bot that created it.

### The bridge object

```json
{
  "id": "2107000000000000009",
  "type": 4,
  "space_id": "2102443061534523000",
  "room_id": "2102443061534523392",
  "name": "Discord #general",
  "avatar": null,
  "platform": "discord",
  "platform_name": null,
  "remote": { "name": "Example Server #general", "url": "https://discord.com/channels/1/2" },
  "driver": "bot",
  "application_id": "2105141069376131072",
  "creator": { "id": "2105141069376131072", "username": "strife", "bot": true },
  "state": "active",
  "state_reason": null,
  "settings": {
    "relay_bots": false,
    "relay_other_bridges": false,
    "reply_pings": true,
    "allow_colour": false,
    "show_profile_links": false
  },
  "created_at": "2026-11-17T12:00:00Z"
}
```

- `platform` is one of `discord`, `matrix`, `irc`, `telegram`, `slack`, `xmpp`, `revolt`, `other`; `other` needs `platform_name` (1-32, shown on the tag: "Mastodon").
- `remote` is what the room is bridged with (name 1-100, an optional `https://` URL). The bot declares it; clients show it as the bridge's own description.
- `state` is `active`, `paused` or `disabled`, and `state_reason` says why it is not running: `paused_by_manager`, `paused_by_driver` (the bot paused its own bridge; it may resume it, and so may the room's managers), `became_private` (the room stopped being open to everyone; someone resumes it with the acknowledgement), `driver_lost_permission` (the bot no longer has View Room, Send Messages or Masquerade there; it resumes by itself once it does) or `encrypted` (disabled while the room is end-to-end encrypted; turning encryption off leaves it paused).
- `settings`: `relay_bots` (copy bots' and webhooks' messages to the platform), `relay_other_bridges` (copy what other bridges post here - off, so a room bridged to Discord and Matrix does not cross-feed), `reply_pings` (a bridged reply may notify the person it answers), `allow_colour` (bridged users may carry a name colour; turning it on needs **Manage Roles**), `show_profile_links` (cards offer the bridged user's profile on their platform).

Everyone who can view the room gets the public **summary** - `{id, platform, platform_name, name, remote, state, state_reason, driver_name, driver_id, room_id, created_at}` - from `GET /rooms/:id/bridges`, from each room's `bridges` list in [`READY`](/docs/gateway/#ready), and from the [`BRIDGE_CREATE` / `BRIDGE_UPDATE` / `BRIDGE_DELETE`](/docs/gateway/#rooms) events. A room is never bridged silently.

### Creating and managing bridges

| Method + path | Who | Body / answer |
| --- | --- | --- |
| `POST /rooms/:id/bridges` | A bot with **Manage Webhooks** and **Masquerade** in the room | `{"platform", "platform_name"?, "name", "avatar"?, "remote"?, "settings"?, "acknowledge_private"?, "reason"?}` → `201`, the bridge. The bot drives it; the room gets the `bridge_created` notice |
| `GET /rooms/:id/bridges` | Anyone who can view the room | the summaries |
| `GET /bridges/:id` | Manage Webhooks in its room, or its bot | the bridge |
| `PATCH /bridges/:id` | Manage Webhooks, or its bot for `name`, `avatar`, `remote` and `state` | `{"name"?, "avatar"?, "remote"?, "settings"?, "state"?: "active" \| "paused", "acknowledge_private"?, "reason"?}`. `allow_colour: true` needs Manage Roles. A bridge cannot move to another room: people agreed to this one |
| `DELETE /bridges/:id` | Manage Webhooks, or its bot | `204`; the room gets the `bridge_deleted` notice |

A room that not everyone in the space can see needs `acknowledge_private: true` to be bridged or resumed: without it the answer is `409 private_room_ack_required` with `audience` (how many people can see it). A room that becomes private later pauses its bridges (`became_private`). An encrypted room refuses with `409 room_encrypted`. At most 3 bridges per room and 20 per space, counted among the room's 15 webhooks (`409 bridge_limit` with `max`). When the bot leaves the space or its application is deleted, its bridges are deleted with it.

### Posting as a bridged user

`POST /bridges/:id/messages` with the driving bot's token (`Authorization: Bot <token>`). The bot must hold View Room, Send Messages and Masquerade in the room at that moment. `wait` defaults to `true` here.

```json
{
  "external_user": {
    "id": "81726354",
    "name": "Alice",
    "avatar_url": "https://cdn.discordapp.com/avatars/81726354/ab12.png",
    "colour": null,
    "bot": false,
    "profile_url": "https://discord.com/users/81726354"
  },
  "external_message_id": "1300000000000000",
  "part": 0,
  "content": "hello from discord",
  "embeds": [],
  "reply_to": { "external_message_id": "1299999999999999" },
  "allowed_mentions": { "replied_user": true }
}
```

| Field | Notes |
| --- | --- |
| `external_user.id` | Required, 1-128 printable characters: who on the other platform said it. Never shown to readers |
| `external_user.name` | 1-32 characters after the [name rules](#managing-webhooks) (no reserved, moderator or role names). A member's name is allowed; clients then say it is not that member |
| `external_user.avatar_url` | `https://`, up to 512 characters, or `attachment://<filename>`. Readers load it through the instance's image proxy |
| `external_user.colour` | 0xRRGGBB, only when the bridge has `allow_colour` |
| `external_user.bot`, `profile_url` | A bot on the other platform; their profile (`https://`, shown only with `show_profile_links`) |
| `external_message_id` | Required, 1-256 printable ASCII: the message on the other platform. With `part` (0-9, one external message as several Strafe messages) it makes the send **idempotent**: a retry of the same pair answers `200` with the existing message and `"duplicate": true` |
| `content`, `embeds`, files | As for [executing a webhook](#executing-a-webhook). Embeds and files also need `@everyone` to have Embed Links / Attach Files in the room |
| `reply_to` | `{"external_message_id", "part"?}` (a message this bridge posted or [linked](#external-message-ids)) or `{"message_id"}` (any message in the room). An unknown one sends without the reply and answers `"reply_dropped": true` |
| `allowed_mentions` | Only `replied_user` counts, and only when the bridge has `reply_pings`. A bridge never pings `@everyone`, `@here` or roles; any `<@id>` in the text renders but notifies nobody |

The answer is the [message](#the-message-object) plus `{"puppet_id", "duplicate"?, "reply_dropped"?}`. The first message from a new `external_user.id` mints the bridged user's `puppet_id`; later ones update their last-known name and avatar. Each message keeps the name and avatar it was sent with.

| Method + path | Notes |
| --- | --- |
| `GET /bridges/:id/puppets/:external_user_id` | The bridged user: `puppet_id`, name, avatar, `blocked` |
| `PATCH /bridges/:id/puppets/:external_user_id` | Update the name, avatar, profile URL or `bot` flag for future messages. Omit `bot` to keep its current value |
| `DELETE /bridges/:id/puppets/:external_user_id` | Forget them now (a privacy request on the other platform): the record and its id-map entries go; their messages stay with the name they were sent under |

### External message ids

Both directions are kept, ids only and never text, for `BRIDGE_MAP_TTL_DAYS` (30 by default) after each message, and removed at once with the bridge or the bridged user.

| Method + path | Notes |
| --- | --- |
| `PUT /bridges/:id/messages/:message_id/external` | `{"external_message_id", "part"?}`: you copied this Strafe message to the platform under that id (`204`; `409 external_message_conflict` if the id already maps elsewhere). Replies to the copy then resolve, and its edits, deletes and reactions reach your feed with the external ids |
| `GET /bridges/:id/messages/external/:external_message_id` | `{"message_id", "room_id", "part", "direction": "inbound" \| "outbound", "external_message_id", "parts": [...]}`: the top-level fields are the lowest part's entry, and `parts` lists every part's entry (same shape, without `parts`), lowest first - a message split in several Strafe messages has one per part. `404 unknown_external_message` when nothing maps |
| `GET /bridges/:id/messages/:message_id/external` | The external ids of a Strafe message: an array of `{"message_id", "room_id", "part", "direction", "external_message_id"}` |
| `PATCH /bridges/:id/messages/external/:external_message_id` | `{"content"?, "embeds"?, "part"?}` - edit a message this bridge posted; `MESSAGE_UPDATE` |
| `DELETE /bridges/:id/messages/external/:external_message_id` | Every part (or `?part=`); `MESSAGE_DELETE`. `404 unknown_external_message` once the entry expired |
| `PUT` / `DELETE /bridges/:id/messages/external/:external_message_id/reactions/:emoji/:external_user_id` | The bridged user reacts or withdraws it. Also `/bridges/:id/messages/:message_id/reactions/…` for a Strafe message. `@everyone` needs Add Reactions (and Use External Emojis); custom emoji must be the space's own |

A Strafe id works in place of `external/:external_message_id` in every path (`/bridges/:id/messages/:message_id`).

### Room rules for bridged users

A bridged user may do what a member with no roles may do in the room, and no more than the bot itself:

| Rule | For bridged users |
| --- | --- |
| `@everyone` cannot send in the room | `403 puppet_cannot_send` (the bridge becomes one-way) |
| `@everyone` lacks Attach Files, Embed Links or Add Reactions | Files, embeds or reactions refused: `403 missing_permissions` with `permission` |
| Slowmode, automod content rules | Applied to each bridged user on their own |
| Verification level | Not applied (there is no Strafe account to be old enough); enforce your platform's own |
| Moderator block | `403 puppet_blocked` |
| Rate | Per bridge 50 sends per 10 s and 100 edits, deletes and reactions per 10 s; per bridged user 5 per 5 s; plus the room's 30 per 10 s shared with webhooks (`429 rate_limited` with `scope`: `bridge`, `puppet` or `room`) |

### Blocking a bridged user

| Method + path | Who | Notes |
| --- | --- | --- |
| `PUT /bridges/:id/blocks/:puppet_id` | Kick Members, or Manage Messages in the room | `{"reason"?}`. Their sends, edits and reactions through this bridge are refused from now on; audit-logged; the bot gets [`BRIDGE_PUPPET_BLOCK`](/docs/gateway/#bridge-feed) so it can say so on the other side |
| `DELETE /bridges/:id/blocks/:puppet_id` | same | Unblock |
| `GET /bridges/:id/blocks` | same | The blocks, newest first: `{puppet_id, name, avatar, reason, blocked_at, blocked_by}` |

Moderators delete bridged messages with the ordinary [delete](#delete-rooms-id-messages-msg-id-own-or-manage-messages); the bot hears it as `BRIDGE_MESSAGE_DELETE` with `by_moderator: true`.

### Loops and the feed

Every message a bridge posts has `webhook_id` and `masquerade.kind: "bridge"`; every webhook message has `webhook_id`. A bot that is not a bridge should skip messages with `webhook_id` (strafe.js: `message.webhookId`, `message.isBridged`).

A bridge's bot also still receives the ordinary `MESSAGE_CREATE` events of a room it is in, but a bridge must copy only what its [feed](/docs/gateway/#bridge-feed) gives it: the feed is already filtered (people who said no, the bridge's own messages, other bridges and bots unless the settings say so, system notices, threads, anything from before the bridge existed).

After downtime, use `GET /bridges/:id/messages?after=<message id>&limit=100&with_cursor=true` (requires Read Message History). The response is `{"messages": [...], "next_after": "…"}`. Each entry is a filtered `BRIDGE_MESSAGE_CREATE` payload, oldest first. Pass `next_after` as the next request’s `after` even if `messages` is empty. It advances past the last message checked, including messages excluded by consent. Stop when `next_after` is null. Omitting `with_cursor` returns the original array without a cursor.

### Bridges and privacy

A bridge copies a room's messages to a third party, under that platform's terms. So:

- **People decide.** Each person has an account default - *Settings › Privacy › Bridges*, "Let bridges copy my messages to other platforms" - and a per-space choice in the space's menu (*Bridge privacy*: use my default, allow, don't allow). A space is in **opt-out** mode (everyone is copied unless they said no; the default) or **opt-in** mode (only people who said yes for that space); Manage Space switches it, and it is audit-logged. The effective answer for a person in a space is their per-space choice, else "no" if their account default is off, else the space's mode.
- **The server enforces it**, on the feed, before anything reaches the bot. The bot never gets a list of who said no; when someone switches to "no", it gets one `BRIDGE_OPTOUT` with the external ids of that person's messages it copied, so it can delete those copies.
- **Members of other instances** in a federated space are left out of every bridge's feed until their own instance can say what they chose.
- **Never silent**: the room shows a "Bridged: Discord" badge (what it is bridged with, by which bot, and whether *your* messages are copied), a notice when a bridge arrives or goes, and a one-line hint over the composer the first time you post there.
- **What is stored**: the bridge's configuration; on each bridged message, the name, avatar URL, platform and bridged-user id it was sent with; per bridged user, their external id, last name, avatar and profile link and any block, until 90 days without a message (`BRIDGE_PUPPET_TTL_DAYS`), until the bot forgets them, or until the bridge goes; the id map for 30 days (`BRIDGE_MAP_TTL_DAYS`); people's consent choices until they change them or delete their account. Pictures from other platforms load only through the instance's image proxy, so readers' browsers never contact that platform. External user ids are never shown to readers; moderators act on `puppet_id`.

| Method + path | Who | Body / answer |
| --- | --- | --- |
| `GET /users/@me/bridge-consent` | You | `{"default": "allow" \| "deny" \| null}` (null: never set) |
| `PUT /users/@me/bridge-consent` | You | `{"default": "allow" \| "deny"}` |
| `GET /spaces/:id/members/@me/bridge-consent` | A member | `{"state": "inherit" \| "allow" \| "deny", "mode": "optout" \| "optin"}` |
| `PUT /spaces/:id/members/@me/bridge-consent` | A member | `{"state": "inherit" \| "allow" \| "deny"}`. Turning it to `deny` sends `BRIDGE_OPTOUT` to the space's bridges |
| `PUT /spaces/:id/bridge-consent` | Manage Space | `{"mode": "optout" \| "optin"}` |

### Bridge errors and limits

| Status | `code` | When |
| --- | --- | --- |
| `400` | `invalid_platform`, `invalid_name` (+`reason`), `invalid_avatar`, `empty_message`, `invalid_embed` (+`path`) | The request |
| `403` | `missing_permissions` (+`permission`), `room_encrypted`, `bridge_inactive` (+`state`, `state_reason`), `puppet_cannot_send`, `puppet_blocked` | |
| `404` | `unknown_bridge`, `unknown_message`, `unknown_external_message`, `unknown_puppet` | |
| `409` | `bridge_limit` (+`max`), `private_room_ack_required` (+`audience`), `external_message_conflict`, `room_encrypted` | |
| `429` | `rate_limited` (+`retry_after`, `scope`: `bridge`, `puppet`, `room`) | See [Room rules](#room-rules-for-bridged-users) |

## Voice

Present only when the instance runs voice (`features.voice.enabled` on `GET /`). Media goes through the instance's media server ([LiveKit](https://livekit.io)); this API decides who may join and keeps the voice states every client renders. Every call is **end-to-end encrypted**: each participant encrypts their own media with a key of their own and sends it to the others device to device (below), so the media server forwards only ciphertext. There is no unencrypted mode.

### The voice state object

`user_id`, `room_id`, `space_id` (space rooms), `session_id`, `identity` (the participant's media identity, `<user id>.<session id>`, or `@<id>:<domain>.<session id>` on a federating instance), `self_mute`, `self_deaf`, `mute`, `deaf` (by a moderator), `self_video`, `self_stream`, `suppress` (cannot send audio: no **Speak**, or in a stage's audience), `speaker`, `hand_raised_at` and `invited_to_speak` ([stage rooms](#stage-rooms) only, left out when not so), `priority_speaker`, `connected` (the media connection is up), `joined_at`, `token_issued_at`, and `user` (`id`, `username`, `display_name`, `avatar`, `home_domain`, `origin_id`, and `bot: true` for a bot).

### `POST` /rooms/:id/voice/join — *Connect*

`{"self_mute"?, "self_deaf"?}`. Joins a voice room (or starts or answers the call in a PM), leaving any other first: an account is in one voice room at a time. Returns `{"url", "token", "room_name", "state", "states", "bitrate"}`: connect to the media server at `url` with `token`, publish audio at no more than `bitrate` bits per second. `states` is everyone already there. **Speak** is needed to publish audio, and the token only allows what the permissions do. A full room is `409` with code `room_full`.

### `POST` /voice/leave, `PATCH` /voice/state

Leave the current call; change your own `self_mute`, `self_deaf`, `self_video`, `self_stream` (only the fields given).

### `GET` /rooms/:id/voice/states

`{"states": [...], "call"}`: who is in the room now.

### `PATCH` /spaces/:id/members/:userId/voice, `DELETE` /spaces/:id/members/:userId/voice

Server mute and deafen (`{"mute"?, "deaf"?}`, **Mute Members** / **Deafen Members**), move to another voice room of the space (`{"room_id"}`, **Move Members**), and disconnect (`DELETE`, **Move Members**).

Equinox checks every change in a PATCH before applying any of them. A move requires **Move Members** in both rooms. The member must be able to view and connect to the destination. The usual room limit applies, including the exemption for members who have **Move Members** there. An inaccessible destination returns `400` and a full room returns `409 room_full`.

### Stage rooms

A voice room with `stage: true`. Everyone who joins arrives in the **audience**, the space's owner included: they hear and see the stage and can send nothing, which the media server enforces. A **moderator** (whoever holds **Mute Members** in the room) brings people up to speak. **Speak** is what lets a member raise a hand, be invited and be on stage at all; **Video** is needed for a camera or screen there, as anywhere. A client that does not know about stages sees an ordinary voice room in which it may only listen.

`PATCH /rooms/:id/stage/:userId` (`@me` for yourself), `{"hand_raised"?, "speaker"?}`, answers `204`. The change arrives as a `VOICE_STATE_UPDATE`.

| | |
| --- | --- |
| `{"hand_raised": true}` on yourself | Ask to speak. The state gets `hand_raised_at`, the order moderators see hands in |
| `{"hand_raised": false}` | Take the hand down: your own, or anyone's as a moderator |
| `{"speaker": true}` as a moderator | Someone whose hand is up goes on stage, and so does a bot. Anyone else is **invited** (`invited_to_speak`) and decides for themselves |
| `{"speaker": true}` on yourself | Accept an invitation, or go up as a moderator |
| `{"speaker": false}` | Leave the stage or decline an invitation; as a moderator, move someone to the audience or take an invitation back. Not the owner, except by the owner |

People go on stage with `self_mute` set, so nobody's microphone opens because of what someone else did; a bot does not. A speaker whose connection drops keeps their place for two minutes; one who leaves, or is moved or disconnected by a moderator, does not. Errors: `400` `not_stage`, `403` `not_invited` (going up without an invitation), `409` `cannot_speak` (they lack **Speak**), `403` without the permission, `409` when they are not in the room. In a space hosted on another instance the hosting one decides, and an error carries only its text.

A member of the audience sends no media, so they need not hand out a media key; do that on going up, before publishing.

### Bots in voice

A bot joins a **space voice room** with its bot token, like a person: Connect to join, Speak to be heard, and it counts toward the room's user limit. In a [stage room](#stage-rooms) it arrives in the audience and may publish once a moderator brings it up. The space may be hosted on another instance: the bot still joins through its own, and the `url` in the answer is the hosting instance's media server. A PM call answers `403` with code `bot_voice_room`. Clients show it with its bot tag.

A bot's media is end-to-end encrypted like everyone's, so it does what a client does:

1. Register an encryption device (`POST /devices`) and upload its Olm identity and one-time keys (`POST /devices/:id/keys/upload`), in the Matrix client-server shapes (`device_keys`, `one_time_keys`, `fallback_keys`). The bot's user id there is `@<bot id>:<domain>`, with `domain` the instance's federation domain, or `strafe.internal` when it does not federate.
2. Join the room, connect to the media server with frame encryption on: a key per participant (no shared key), HKDF over the raw key with salt `LKFrameEncryptionKey`, a 16-slot key ring, AES-GCM.
3. Make a random 32-byte media key and send it to every device of everyone else in the room, Olm-encrypted (`POST /devices/keys/query`, `POST /devices/keys/claim`, then `PUT /devices/send_to_device/m.room.encrypted/:txn_id?sender_device_id=`), as an inner event of type `chat.strafe.call_key` with content `{"room": "!<room id>:<domain>", "room_id", "identity", "key_index", "key"}` (`key` in base64). For a room with a `federation` object (hosted on another instance), `room` is `!<origin_id>:<origin_domain>` from it, and people from other instances are `@<origin_id>:<home_domain>`; a key naming the room any other way is dropped.
4. Read its to-device messages (the gateway's `TO_DEVICE` event says one arrived; `GET /devices/:id/to_device`, then `POST /devices/:id/to_device/ack`), and install each `chat.strafe.call_key` for its `identity` - only if the identity belongs to the user the Olm decryption names as the sender.
5. Whenever someone joins or leaves (`VOICE_STATE_UPDATE`), make a new key on the next slot, send it, and switch to it once it went out.

The instance lets anyone exchange keys with a bot's device **only while they share a voice room with it**, and clients never give a bot the keys of an encrypted text room, so a bot's device carries call keys and nothing else: it still cannot read an encrypted room. [strafe.js](https://github.com/StrafeChat/strafe.js) does all of this in `@strafechat/strafe.js/voice` (`joinVoiceRoom()`, an audio player, ffmpeg-decoded files and streams).

## GIFs

The instance proxies GIF search, so the provider's API key stays on the server and the search request comes from the instance, never from the person searching: not their address, cookies or account. The GIFs themselves (`url`, `preview_url`, `still_url`) are served by the provider's CDN, so whatever loads them is seen by the provider. Trending pages are cached for two minutes; searches are passed straight through and not cached.

### `GET` /gifs/search, `GET` /gifs/trending

| Parameter | |
| --- | --- |
| `provider` | `giphy` (the default) or `heypster` - one of `features.gifs.providers` on `GET /` |
| `q` | Search only, and required there. Trimmed, and cut to 50 characters |
| `limit` | 1-50, default 24 |
| `offset` | 0-4999, default 0 |

Results are rated up to PG-13.

```json
{ "results": [{ "id": "…", "title": "…", "url": "https://…/giphy.gif", "width": 480, "height": 270, "preview_url": "https://…/200w.gif", "preview_width": 200, "preview_height": 113, "still_url": "https://…/200w_s.gif" }], "next_offset": 24, "total_count": 1000 }
```

`url` is the rendition to send or embed, `preview_url` a smaller animated one for a picker grid, and `still_url` (absent when the provider has none) a single frame to show while it loads. Every URL is `https://`; an item without a usable preview and full rendition is left out, so a page can hold fewer than `limit`. Pass `next_offset` as `offset` for the next page, and stop once it reaches `total_count`.

## Image proxy

### `GET` /media/v1/external/:sig/:src — *no auth*

Serves the instance's copy of a picture from elsewhere: the addresses message objects give as an embed's `proxy_url` / `proxy_icon_url` ([Embeds › Images](/docs/embeds/#images)). Do not build these yourself; the signature is what lets a request through, and only the instance can make one. On an instance without a configured public URL, `proxy_url` is a path starting with `/media/v1/`: resolve it against your API base.

A success is the image (png, jpeg, gif or webp, its type judged from the bytes) with `Cache-Control: public, max-age=86400`, `X-Content-Type-Options: nosniff` and a sandboxing `Content-Security-Policy`. Errors are `{"error": "…"}`:

| Status | |
| --- | --- |
| `400` | A bad or forged signature |
| `404` | The source has no such picture |
| `413` | Larger than the instance's size limit (8 MB by default) |
| `415` | Not a png, jpeg, gif or webp, or more than 16384 pixels a side |
| `502` | The source could not be reached or did not answer properly |
| `429` | Too many uncached fetches from one address (more than 60 a minute); see `Retry-After` |

`404`, `413`, `415` and `502` are remembered for 15 minutes and sent with `Cache-Control: public, max-age=900`.

| Status | Body | When |
| --- | --- | --- |
| `400` | `{"error": "unknown gif provider", "code": "gif_provider_unknown"}` | `provider` is neither `giphy` nor `heypster` |
| `400` | `{"error": "query is required"}` | `q` is empty on `/gifs/search` |
| `404` | `{"error": "gif provider not configured", "code": "gif_not_configured"}` | The instance has no key for that provider |
| `502` | `{"error": "gif provider unavailable", "code": "gif_upstream"}` | The provider failed or answered with an error |
| `503` | `{"error": "gif provider unavailable", "code": "gif_upstream"}` | The provider is rate limiting the instance; try again later |

## Reports (session only)

### `POST` /reports

`{"target_type": "user" | "space", "target_id", "reason", "details"?, "space_id"?, "room_id"?, "message_id"?, "tell_home"?}`. Reports an account, a bot or a space to this instance's administrators. `reason` is `spam`, `harassment`, `hate`, `sexual`, `violence`, `illegal`, `impersonation` or `other`. `201` with the report, `409` while you have an open one about the same target.

When the target is a bot and `space_id` names a space you share with it, the people who manage that space get the reason and details too, without your name (`told_space: true`). When the target lives on another instance, `tell_home: true` also passes the reason and details to that instance's administrators, again without your name (`told_home: true`). For a person's message in a space room you can see, they are told which message it is, never what it says. A report from a PM or a group names no message, because that would give you away.

## Applications (session only)

Managed from the client's *Settings → Developers*; listed for completeness. Only a person's session may call them, never a bot or an OAuth2 token.

| Method and path | |
| --- | --- |
| `GET` /applications | Your applications |
| `POST` /applications `{"name"}` | Create; returns the app with `client_secret` (once) |
| `GET` /applications/:id, `PATCH` (`name`, `description`, `icon`, `redirect_uris`, `bot_public`, `install_permissions`, `disclosure`), `DELETE` | `icon: ""` removes the icon; `install_permissions` (a decimal string) is what the bot asks for when added from inside the app; `disclosure` is what you say the bot does, sent whole ([About a bot](#about-a-bot)) |
| `POST` /applications/:id/icon (multipart `file`) | Upload the application's own icon (consent screen, lists); answers `{ "icon": url }` |
| `GET` /applications/:id/public | Public profile of any application (id, name, description, icon, has_bot, bot_public, install_permissions, bot, [about](#about-a-bot)) - how a client shows *Add to Space* on a bot's profile |
| `POST` /applications/:id/secret | New client secret (once) |
| `POST` /applications/:id/bot | Add the bot; returns it with its `token` (once) |
| `PATCH` /applications/:id/bot (`display_name`, `about_me`, `bio`, `accent_color`), `POST` /applications/:id/bot/avatar, `POST` /applications/:id/bot/banner (multipart `file`) | The bot's profile, edited by the application's owner |
| `POST` /applications/:id/bot/token | New bot token (once); disconnects the bot |
| `GET` /applications/:id/stats?days=30 | How the bot is doing ([Bot statistics](#bot-statistics)) |
| `GET`, `PUT` (`url`, `events`), `DELETE` /applications/:id/endpoint, `GET` /applications/:id/endpoint/deliveries | Where the bot gets its commands over HTTP, and the last requests ([HTTP endpoint](/docs/http-endpoint/#settings-over-the-api)) |
| `GET` /oauth2/@me/grants, `DELETE` /oauth2/@me/grants/:app_id | The applications you authorized, and revoking one |

OAuth2 endpoints (`/oauth2/token`, `/oauth2/token/revoke`, `/oauth2/@me`) are on the [OAuth2](/docs/oauth2/) page.

### Bot statistics

`GET /applications/:id/stats` answers the application's owner; `days` is `7`, `30` (the default) or `90`.

```json
{
  "days": [{ "date": "2026-12-24", "spaces": 12, "members": 840, "commands": 31, "answered": 30, "missed": 0, "presses": 9, "requests": 410, "refused": 3, "disconnects": 1 }],
  "commands": [{ "name": "remind list", "uses": 31, "answered": 30, "missed": 0 }],
  "instances": [{ "domain": "", "spaces": 11, "members": 800, "uses": 38 }, { "domain": "other.example", "spaces": 1, "members": 40, "uses": 2 }],
  "refusals": [{ "status": 429, "count": 3 }],
  "connections": { "online": true, "opened": 2, "closed": 0, "lost": 1, "dropped": 0 }
}
```

`days` holds every day asked for, oldest first, in UTC. `spaces` and `members` are `null` on a day they were not counted; they are counted a few times a day, and when you ask (at most every five minutes). Someone in two of the bot's spaces counts twice, and the bot itself is not counted. The rest is written every half minute, so the newest uses can be missing.

- `commands` are uses that reached the bot, and `answered` the ones it gave a first answer. `missed` are attempts while the bot was offline, which are not in `commands`. Suggestions while typing are not counted. Past 300 different names a day, the rest is under the name `""`.
- `presses` are buttons, menus and forms.
- `refused` are requests answered with a status of 400 or more; `refusals` says which.
- `domain` is `""` for the instance the bot lives on. `uses` there is commands and presses.
- Connections end `closed` by the bot, `lost` without a word (a crash, the network), or `dropped` by the instance (a restart, a new token).

Totals are deleted after 90 days, and with the bot.

### About a bot

`about` comes with the public profile of an application that has a bot, with the consent page's data, with a bot's Discover card and with [`GET /spaces/:id/bots`](#get-spaces-id-bots-manage-space):

```json
{
  "created_at": "2026-12-20T10:00:00Z",
  "changed_at": "2026-12-23T18:00:00Z",
  "spaces": 50,
  "owner": "sam",
  "says": { "reads_messages": true, "uses_voice": false, "sends_pms": false, "stores": "Warnings, for 90 days. No messages.", "privacy_url": "https://bot.example/privacy", "show_owner": true }
}
```

`says` is the developer's `disclosure` and nobody checks it: present it as their word. The rest is what the bot's own instance knows. `spaces` is rounded down to 10, 50, 100, 500, 1000, 5000 or 10000, and `0` means fewer than 10. `changed_at` is when the disclosure or the default install permissions last changed. `owner` is there only when the developer shows it. `says` is absent while they have said nothing, and `about` itself when the bot's instance does not say (an older version, or it cannot be reached). In `disclosure`, `stores` holds at most 500 characters and `privacy_url` is an `http` or `https` address of at most 300.

## Encryption devices

Each browser or app that reads end-to-end encrypted messages is a device with keys of its own.

| Method and path | |
| --- | --- |
| `POST` /devices | Register a device; returns `{"device_id"}` |
| `GET` /devices | Your devices: `{"device_id", "has_keys", "ed25519", "one_time_key_count", "created_at", "updated_at"}` |
| `POST` /devices/:id/keys/upload | Publish or top up its keys, in the Matrix `/keys/upload` shape |
| `DELETE` /devices/:id | Revoke a device: its keys and the messages waiting for it are deleted, and the sign-in it uses ends. Returns `{"session"}`: `ended`, `yours` (your own sign-in, which stays) or `unknown` (the device has not connected since the instance began recording this; it is signed out when it next does). Fires `DEVICE_REVOKED` |

A revoked id cannot publish keys again. A sign-in from before the revocation that tries is ended (`401`); a bot, and the sign-in that revoked it, get `410` with `"code": "device_revoked"`. After signing in again a client should register a new device. Send `"if_not_revoked": true` with the upload to be told (`410`) rather than have the old identity accepted back.

## Key backup (session only)

The end-to-end encryption key backup (`m.megolm_backup.v1.curve25519-aes-sha2`, the same shape as Matrix's `/room_keys`). The server stores room keys encrypted to the backup's public key and the private key wrapped under the user's recovery code; it can read neither. Only a person's session may call these.

| Method and path | |
| --- | --- |
| `POST` /devices/backup/version `{"algorithm", "auth_data", "wrapped_private_key", "salt", "password"}` | Start a new version; returns `{"version"}`. `password` is the account password, checked again: `400 password is required` without it, `403 invalid password` when wrong. The version this one replaces is kept, keys included, for **7 days** so a replacement the user did not make can be undone; anything older is removed. Fires `KEY_BACKUP_UPDATE` |
| `GET` /devices/backup/version | The current version's public parameters: `{"exists", "version", "algorithm", "auth_data", "etag", "count", "created_at"}`, plus `"previous": {"version", "created_at"}` while a superseded version is still retained (absent otherwise) |
| `GET` /devices/backup/recovery`[?version=N]` | The wrapped private key and salt for a restore. Without `version`, the current one; with it, the current or the retained previous version only - anything else is `404` |
| `DELETE` /devices/backup/version?version=N `{"password"}` | Discard a version and every key in it, immediately; takes the password the same way as `POST`. Deleting the current version makes the retained previous one current again. Fires `KEY_BACKUP_UPDATE` |
| `PUT` /devices/backup/keys?version=N | Upload room keys to the **current** version. Only new sessions count toward the 50,000-session limit. Retries and improved copies of existing sessions still work at capacity. A superseded version answers `404`, which is how a device that missed `KEY_BACKUP_UPDATE` learns the version moved |
| `GET` /devices/backup/keys?version=N`[&after=<cursor>]` | One page of a version's keys - the current or the retained previous one |

## Errors

```json
{ "error": "missing permission to send messages in this channel" }
```

| Status | When |
| --- | --- |
| `400` | Invalid JSON, a missing or invalid field, an id that is not a snowflake; OAuth2 `invalid_*` errors. A refused embed adds `"code": "invalid_embed"` and the `path` of the field, e.g. `"embeds[0].fields[3].value"` ([Embeds › Errors](/docs/embeds/#errors)); a refused button or menu `invalid_component`, likewise. A permission written as a string with a bit the instance does not know: `unknown_permission_bits` |
| `401` | No credential, or an invalid / expired / reset one |
| `403` | Not a member, missing permission, role hierarchy, banned, an OAuth2 token without the needed scope (`insufficient_scope`), or a PM whose other account was deleted (`recipient_deleted`) or lives elsewhere and is blocked by this instance (`recipient_suspended`) |
| `404` | No such space / room / message / role, or one you cannot see |
| `409` | A conflict (an application that already has a bot, the application limit) |
| `429` | Rate limited or slowmode; see below |
| `500` | Something broke server-side. Retry with backoff |
| `502`, `503` | A service the instance relays to (a GIF provider, or the instance hosting a space) failed or is limiting the instance. Retry later |

## Rate limits

| What | Limit |
| --- | --- |
| `POST /oauth2/token`, `POST /oauth2/token/revoke` | 20 per minute per IP |
| Creating applications, secrets and bot tokens | 20 per minute |
| Invite previews (JSON and link cards combined) | 60 per minute per address |
| Space widgets | 60 per minute per address |
| Typing indicators | One broadcast per 5 s per room (extra calls succeed silently) |
| `GET /gifs/search`, `GET /gifs/trending` | 60 per minute per account, each |
| Gateway `op 2` frames | Up to 4,096 bytes of encoded `d` per send. Burst of 20 per connection, refilling one every 250 ms |
| Webhooks | Executing: 5 per 2 s per webhook and 30 per 10 s per room; editing or deleting its messages: 30 per minute per webhook; failed token checks: 30 per minute per address. See [Webhooks](#webhook-errors-and-limits) |
| Bridges | Per bridge 50 sends and 100 edits, deletes and reactions per 10 s; per bridged user 5 per 5 s; the room's 30 per 10 s shared with webhooks. See [Bridges](#room-rules-for-bridged-users) |
| Messages in a room with slowmode | One per `slowmode_seconds` per member; `429` with `retry_after` (seconds) and a `Retry-After` header. Members with Manage Messages are exempt |
| Custom emoji uploads | Per account: 10 per minute `POST /spaces/:id/emojis`, 5 per minute `POST /spaces/:id/emojis/bulk` (up to 10 images each) |
| Space member profiles | Per account: 60 per minute reading one member, 20 per minute `PATCH`, 10 per minute image uploads |
| Member roles (`PUT …/members/:userId/roles`, `PUT` / `DELETE …/members/:userId/roles/:roleId`) | 120 per minute per account |
| Sign-in, registration, key backup | Separate tight limits (not relevant to bots) |

Other routes can also have limits. Address limits group IPv6 clients by /64 and count IPv4 addresses individually. Replicas sharing a Redis store count requests together. When regional Scylla limits are enabled, security-sensitive routes such as sign-in share a limit across regions.

On `429`, wait for the number of seconds in `Retry-After` before retrying. If the instance cannot check a shared route limit, it returns `503`. Back off before retrying a failed request.
