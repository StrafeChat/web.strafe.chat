---
title: Gateway
description: The WebSocket protocol - connecting, opcodes, the READY payload, heartbeat, subscriptions, and a reference of every event with its payload.
---

# Gateway

The gateway ("Stargate") is the real-time side of the API: one WebSocket connection over which the server pushes every event the connected account can see. Bots and clients use the same protocol.

This instance's gateway: <code data-instance="gateway">wss://your-instance.example/gateway/events</code>

## Connecting

Open a WebSocket to the gateway URL with the credential in the handshake:

```http
GET /gateway/events HTTP/1.1
Host: your-instance.example
Authorization: Bot <bot token>
Upgrade: websocket
```

- Bots send `Authorization: Bot <token>`. Bot tokens are accepted from the header **only** - never in the URL, where they would end up in logs.
- The Strafe client uses its session token (`Authorization: Bearer`, or `?token=` because browsers cannot set headers on a WebSocket). OAuth2 access tokens cannot open a gateway connection.

A rejected handshake is an HTTP error with a JSON body: `401` `{"op": 8, "d": {"code": 401, "message": "invalid bot token"}}`. A bot, unlike a browser page, sends no `Origin` header, so the instance's allowed-origins list does not apply to it.

The first frame after a successful upgrade is `READY` (`op 4`).

## Frames

Every frame is a JSON object with an `op` and, usually, a `d`.

### Client → server

| `op` | Name | `d` | |
| --- | --- | --- | --- |
| `0` | Heartbeat | - | Optional; resets the read timeout. Answered by nothing |
| `1` | Subscribe | `{"space_id": "<space or room id>"}` | Start receiving a space's or a room's events. The server subscribes a connection itself as the account gains access, so this is for what it did not; see [Subscriptions](#subscriptions). A subscribe the account may not have is refused with `4403`. Subscriptions that need authorizing are rate limited per connection (a burst of 60, refilling ten a second; `4029` when exceeded); re-subscribing to a channel you already hold is free. A subscription ends when the membership that allowed it does: being kicked or banned, leaving, or losing View on a room drops it server-side. One account may hold 25 connections per gateway |
| `2` | Send | `{"space_id": "<room id>", "type": "typing", "content": {…}}` | Publish a lightweight event to a room's subscribers (typing). Messages are **not** sent this way - use REST |
| `5` | Unsubscribe | `{"space_id": "…"}` | Stop receiving a space's or a room's events |
| `6` | Ping | - | Answered with `op 7` |
| `9` | Activity | `{"activities": [{"type": "playing", "name": "…", "started_at": 1761000000000}]}` | Say what the account is doing on this connection; `null` or `[]` clears it. At most one game and, where `features.listening` is on, one song, rate limited per connection (a burst of 5, then one every 12 s; over budget the latest report is applied when a token frees, without an error). See [Activity](#activity) |
| `10` | Automatic idle | `{"idle": true}` or `{"idle": false}` | Report this connection’s app inactivity without changing the saved status. Send only when `READY.automatic_idle` is true. See [Automatic idle](#automatic-idle) |

### Server → client

| `op` | Name | `d` |
| --- | --- | --- |
| `3` | Event | `{"t": "MESSAGE_CREATE", "space_id": "…", "room_id": "…", "d": {…}}` - see [Event envelope](#event-envelope) and [Events](#events) |
| `4` | Ready | The [READY payload](#ready) |
| `7` | Pong | - |
| `8` | Error | `{"code": 4001, "message": "…"}` |

### Event envelope

An event frame nests: the outer `d` is the envelope, its `t` is the event type and its inner `d` the payload:

```json
{
  "op": 3,
  "d": {
    "t": "MESSAGE_CREATE",
    "space_id": "2102226824774811648",
    "room_id": "2102443061534523392",
    "d": { "id": "2105141774585434112", "room_id": "2102443061534523392", "space_id": "2102226824774811648", "sender_id": "…", "plaintext": "ping" }
  }
}
```

| Field | |
| --- | --- |
| `t` | The event type |
| `space_id` | The space the event belongs to. Absent for private message and group PM events, and for account events about no space (a friend request, a key backup) |
| `room_id` | The room the event is about: a text or voice room, a thread, a PM. Absent for space-wide events (roles, members, the space's settings) |
| `user_id` | Only on events delivered on the account's own channel, where it names that account - you, never whoever caused the event (the payload says who did) |
| `d` | The payload - see [Events](#events) |

Payloads carry the same ids, the way Discord's carry `channel_id` and `guild_id`: an object about a room has `room_id`, and `space_id` when the room is in a space; a space event has `space_id`. A missing id is absent, never `null`, so a room event without `space_id` is from a private message or group PM. The envelope's other fields (`origin`, `region`) are for the instance's own use.

> **Changed in November 2026.** The envelope's `space_id` used to repeat the room's id on room events, and `room_id` held the space's id on space-wide events. A bot that read `space_id` as the room should read `room_id` (or the payload's `room_id`, which was always right); `space_id` now only ever names a space. An instance in the middle of an upgrade can send the old form for a moment.

## READY

```json
{
  "op": 4,
  "d": {
    "user": { "id": "2105141069376131072", "username": "Docs_Bot", "display_name": "Docs Bot", "public_flags": 0, "bot": true },
    "session_id": "0",
    "rooms": [ { "id": "…", "type": 1, "recipients": ["…"], "e2ee_enabled": true, "created_at": "…" } ],
    "relationships": [],
    "spaces": [
      {
        "id": "2102226824774811648", "name": "Unread Test Space 2", "icon": "", "owner_id": "…",
        "everyone_role_id": "2102226824779005952",
        "roles": [ { "id": "…", "name": "@everyone", "permissions": 2334751, "position": 0, "color": 0, "hoist": false, "mentionable": false } ],
        "system_room_id": "…", "default_message_notifications": 0, "afk_timeout": 0
      }
    ],
    "space_rooms": {
      "2102226824774811648": [
        { "id": "2102443061534523392", "type": 3, "name": "files-test", "topic": "", "position": 3, "parent_id": "…", "e2ee_enabled": false, "slowmode_seconds": 0,
          "permission_overrides": [ { "role_id": "…", "allow": 0, "deny": 2 } ], "user_overrides": [] }
      ]
    },
    "voice_states": [],
    "calls": []
  }
}
```

| Field | |
| --- | --- |
| `user` | The connected account, with its own `presence` as only you see it: `invisible` stays `invisible`, and `activities` holds what any of your connections reports (see [Activity](#activity)) |
| `automatic_idle` | `true` when this gateway supports connection-scoped automatic idle (`op 10`); absent on older gateways |
| `session_id` | The client session's id; `"0"` for a bot (a bot has no session row - its token is the credential) |
| `rooms` | Private messages and group PMs (room types `1` and `2`) with their `recipients` |
| `relationships` | Friends (`type` `1`), blocked people (`2`), friend requests (`3` incoming, `4` outgoing), and people you ignore. A friend's `user.presence` carries their `activities`. `user_ignored` is `true` on anyone you ignore, whatever the type; someone you ignore with no other tie has `type` `0` |
| `spaces` | Every space the account is in, each with its `roles` (sorted by position) and settings |
| `space_rooms` | Space id → the rooms you can see in it (text `3`, voice `4`, section `5`, and active threads `6` with their `thread` block), each with `e2ee_enabled`, `slowmode_seconds` and its permission overrides. A bridged room also has `bridges`: the [summaries](/docs/rest/#the-bridge-object) of what it is bridged with. `SPACE_CREATE` carries a space's list in this same form |
| `bridges` | Bots only: the [bridges](/docs/rest/#bridges) your application drives, as full objects. Their [feed](#bridge-feed) comes on this connection with no subscription |
| `voice_states`, `calls` | Who is in which voice room, and ringing PM calls |

Member lists are not in `READY` - fetch `GET /spaces/:id/members` when you need one and keep it current from the member events.

## Heartbeat

The server sends a WebSocket **ping** frame every 54 seconds and closes the connection if nothing (a pong, or any frame) arrives within 60 seconds. Every mainstream WebSocket library answers pings automatically, so a bot has nothing to do. Sending `{"op": 6}` yourself is fine and gets `{"op": 7}` back - useful as a liveness check through proxies.

There is no resume: after a disconnect, reconnect and read `READY` again. To recover messages missed while offline, page `GET /rooms/:id/messages` (newest first, `before=` to go back) until you reach the last id you saw.

## Subscriptions

Events are published on channels: one per **space** (space-wide events: roles, members, settings, rooms everyone in it can see), one per **room** (messages, reactions, typing, pins) and the account's **own channel**. An event's `space_id` and `room_id` say what it is about, not which channel brought it.

The server keeps a connection subscribed to what the account can see:

- **On connect**, a bot is subscribed to every space in `READY.spaces`, every room in `READY.space_rooms` (threads included) and every PM in `READY.rooms`. The Strafe client subscribes to what it shows itself, with `op 1`.
- **On gaining access**, every connection of the account, bot or not, is subscribed by the server as the event announcing it arrives - no `op 1`, and nothing published after that event is missed: the space and the rooms listed in `SPACE_CREATE` (a space joined, created, or a bot installed), the room in `ROOM_CREATE` (a PM or group PM opened, or being added to one) and in `SPACE_ROOM_CREATE` (a room created, or one you were let into), and the thread in `THREAD_CREATE` or on being added to or joining a thread (`THREAD_MEMBER_UPDATE` with `joined: true`). A room or thread announced to a whole space is subscribed on the connections that hold that space. What was sent before the event is history: page `GET /rooms/:id/messages` for it.
- The **own channel** (`user_id` events: relationship requests, new PMs, `SPACE_CREATE`, `SESSION_REVOKED`, read receipts) is always subscribed.

A subscription ends when the access that allowed it does - being kicked or banned, leaving, being removed from a group PM, or losing View on a room drops it server-side, without a frame of its own; `SPACE_LEAVE`, `ROOM_LEAVE` or `SPACE_ROOM_DELETE` on the account's own channel is how you hear.

`op 1` subscribes by hand, for a channel the server did not subscribe you to or one you dropped. The id goes in `space_id` for a space and for a room alike:

```json
{ "op": 1, "d": { "space_id": "2102226824774811648" } }   // the space itself
{ "op": 1, "d": { "space_id": "2102443061534523392" } }   // a room in it
```

A subscribe the account may not have - a room it cannot view, a space it is not in - is refused with error `4403`; the connection stays open. `op 5` with the same payload unsubscribes; a later event that grants the channel again (another `SPACE_ROOM_CREATE` for the room, say) subscribes it again.

## Sending over the gateway

`op 2` publishes a small event to a room's subscribers without going through REST. It is used for typing indicators:

```json
{ "op": 2, "d": { "space_id": "2102443061534523392", "type": "typing" } }
```

The gateway accepts up to 4,096 bytes for the entire `d` object, measured after the gateway encodes it as compact JSON, including field names and escaping. A larger object returns error `4003` and the connection stays open.

Subscribers receive it as a `MESSAGE` event whose `d` is the frame's `d`, with the room's `room_id` and `space_id` on the envelope. It is rate limited per connection (a burst of 20, refilling one every 250 ms) and requires the room subscription. Everything that is *stored* - messages, reactions, membership changes - goes through REST, and the gateway reports it back as an event.

## Automatic idle

A client can report app inactivity on its own socket after `READY.automatic_idle` is true:

```json
{ "op": 10, "d": { "idle": true } }
{ "op": 10, "d": { "idle": false } }
```

The Strafe web client defaults to five minutes without app interaction and returns to active when the window is focused again or receives input. Settings → System & keybinds → Automatic idle turns this off for the device. A reconnect that is already idle adds `idle=1` to the handshake URL so it starts idle without briefly announcing Online; report the current state again after READY.

The gateway combines every live connection, across gateway nodes. Automatic idle appears only when **all** connections are idle. An active connection (including an older client that reports nothing) keeps an otherwise Online account online. Closing a socket removes its report; crashed nodes are ignored and reaped. WebSocket pongs renew the ephemeral report; they do not count as user interaction.

This is a live overlay on a saved Online status, never a `PATCH /users/@me` status change. Manually selected Idle, Do Not Disturb and Invisible keep their meaning; an invisible account remains offline to others. Custom status, games and songs are preserved. Only a boolean is reported: no input contents or input timestamps leave the device, and nothing is written to the profile or activity history. Status changes use the existing `PRESENCE_UPDATE` event and federation presence relay; API member and friend snapshots use the same live state. Idle reports permit a burst of five, then one per second; excess reports receive `4029`.

During an upgrade, update both API and gateway: the API reads the idle overlay for snapshots, while the gateway records reports and broadcasts changes. A new client sends no op 10 to an older gateway, and older clients keep working.

## Activity

`op 9` sets what the account is doing: the game it is playing and the song it is listening to. The Strafe desktop app sends them when someone turns on sharing in its settings, and a bot can use it to show "Playing …" too:

```json
{ "op": 9, "d": { "activities": [ { "type": "playing", "name": "Factory Builder", "started_at": 1761000000000 } ] } }
{ "op": 9, "d": null }   // stopped playing
```

With a song beside the game (only where [`features.listening`](/docs/rest/#instance) is on - an instance without it answers a `"listening"` entry with `4007` and applies none of the report):

```json
{ "op": 9, "d": { "activities": [
  { "type": "playing", "name": "Factory Builder", "started_at": 1761000000000 },
  { "type": "listening", "name": "Song Title", "artist": "Artist", "album": "Album", "player": "Spotify",
    "art": "https://i.scdn.co/image/…", "started_at": 1761000100000, "ends_at": 1761000310000 }
] } }
```

- **One entry of each type at most:** `"playing"`, and `"listening"` where the instance has `features.listening`. The report is the whole state: a type left out is cleared. `name` is cleaned before use - control characters, line and paragraph separators and bidi controls are removed, runs of whitespace become one space, the ends are trimmed - and must then hold 1 to 128 characters (counted in code points), at least one of them visible. `started_at` is unix milliseconds: `0` or absent means now, a time in the future becomes now, and one more than 7 days ago becomes 7 days ago.
- **A song** has the track's title as `name` (cleaned the same way) and may have `artist` and `album` (up to 128 characters), `player` (up to 32), `ends_at` (unix ms, after `started_at`, at most 12 hours later; it moves with a clamped start) and `art`, the cover's https address. An optional field that does not pass is dropped rather than refused. `art` is kept only from known album-art hosts (Spotify, Apple Music, YouTube, the Cover Art Archive) and is served to others through the instance's image proxy, never as the original address; it is never relayed to other instances. A song reported without `art` (Windows' media controls give no address for it) may get one from the instance: the gateway looks the song up on MusicBrainz and the Cover Art Archive, and when it finds the release it sends the song again with the cover, and with that release's `album` if the report had none. An instance can turn this off (`MUSIC_ART_LOOKUP`). Reporting the same song again without `art` changes nothing. Songs are never kept in recent activity.
- **A malformed report** (two entries of one type, an unknown `type`, a name that is empty or too long) is answered with error `4007` and changes nothing. The connection stays open.
- **Rate limit:** a burst of 5 reports per connection, then one every 12 seconds. A report over the budget is not refused: it waits, a newer one replaces it, and the latest is applied when the next token frees, without an error frame. Reporting the same activity again changes nothing and costs nothing.
- **It belongs to the connection.** It is never written to the database: the instance holds it in its short-lived cache and forgets it when the connection closes (after a short grace period, so a quick reconnect does not flicker). A new connection starts with none, so report again after every `READY`. When several of an account's connections report, the most recent report wins.
- **Who sees it:** the account itself, its friends and the members of its spaces - in `PRESENCE_UPDATE`, on [member objects](/docs/rest/#the-member-object) and on friends' relationship entries, as `presence.activities` (the game) and `presence.listening` (the song - kept apart so a client from before it never shows a song as "Playing"). Nobody else sees it while the account appears offline or invisible; its own connections still do. People on other instances see it the way they see the account's status.
- **Recent activity:** if the account has turned on "Show recent activity on my profile", the server also keeps the games it played in the last 14 days (name and times only, nothing else) and serves them at `GET /users/{user.id}/recent-activity` to the same people. It is off by default, a session that appears invisible is never recorded, and turning it off deletes the list.
- **Show the name as plain text** - never as Markdown, a link, emoji or a mention - and isolate its direction (`<bdi>`, `dir="auto"`), since it is someone else's text.

## Events

Room events reach every subscriber of the room; space events reach every subscriber of the space; account events reach only that account. Payloads are the objects described on the [REST](/docs/rest/) page unless noted. In the tables, `"space_id"?` is present when the room is in a space and absent in private messages and group PMs.

### Messages (room)

| `t` | `d` |
| --- | --- |
| `MESSAGE_CREATE` | The [message](/docs/rest/#the-message-object), plus `space_id` when the room is in a space. System notices (joins, leaves) have `sender_id: "0"` and a `system_type`. `embeds` and `components` are always there, arrays (empty when the message has none). A message a [webhook](/docs/rest/#webhooks) posted has `webhook_id` and `masquerade` - most bots skip those to avoid loops |
| `MESSAGE_UPDATE` | The edited message, with `space_id` likewise. It carries the message's whole `embeds` and `components` lists as they now stand - an edit that removed them sends `[]` - and who it mentions now: `mentions`, `mention_roles`, `mention_users`, `mention_everyone` and `mention_here` are always there, empty or `false` for none. Publishing an announcement room's message sends one too, with `flags` now including `1` |
| `MESSAGE_DELETE` | `{"room_id", "space_id"?, "message_id", "expired"?}`. `expired: true` when the room's [retention](/docs/rest/#message-retention) deleted it, not a person |
| `MESSAGE_REACTION_ADD` | `{"room_id", "space_id"?, "message_id", "user_id", "emoji"}` - `emoji` is a unicode string or `"custom:<id>"`. A bridged user's reaction adds `puppet: {"bridge_id", "puppet_id", "platform", "platform_name", "name", "avatar"}` - `platform_name` is the label to show on their tag ("Discord", "Mastodon"), `name` and `avatar` (`null` when they have none) who reacted - and `user_id` is then their `puppet_id`, not an account |
| `MESSAGE_REACTION_REMOVE` | same |
| `ROOM_PINS_UPDATE` | `{"room_id", "space_id"?, "message_id", "user_id", "pinned", "pinned_at", "last_pin_timestamp"}` - a message was pinned (`pinned: true`, with `pinned_at`) or unpinned; `last_pin_timestamp` is when the room's newest remaining pin was made, `null` when none |
| `TYPING_START` | `{"room_id", "space_id"?, "user_id", "timestamp"}` (unix seconds) |

### Commands

| `t` | Channel | `d` |
| --- | --- | --- |
| `INTERACTION_CREATE` | account (bots) | Someone used one of your [commands](/docs/commands/#receiving-an-interaction), is typing an option with autocomplete, pressed a [button or menu](/docs/commands/#buttons-and-menus) of yours or sent a [form](/docs/commands/#forms). Not sent to a bot with an [HTTP endpoint](/docs/http-endpoint/), which gets them there |
| `INTERACTION_RESPONSE` | account (people) | What came of a command you used, something you pressed or a form you sent: `{"interaction_id", "room_id", "bot_id", "kind"}`. `kind` is `deferred` (the bot is working on it; `ephemeral` when the answer will be for you alone), `message` and `update` (`message`: an answer for you alone, or its new state; `keep` lists the parts of `plaintext`, `embeds` and `components` that an update leaves as you have them; `message.component_token` is what [pressing its buttons](/docs/commands/#for-clients) takes), `form` (`form`: `{"custom_id", "title", "components", "token"}`, to be filled in), `delete` (`message_id`, or none when a deferral ended without an answer), `choices` (`choices`: suggestions), `done` (`message_id`: the bot answered in the room) or `failed` (the bot's [HTTP endpoint](/docs/http-endpoint/) could not be reached or gave no valid answer). It can arrive before the request that used the command returns |
| `SPACE_COMMANDS_UPDATE` | space | `{"space_id", "bot_id"}` - a bot's commands, or who may use them, changed. It says only that: refetch `GET /rooms/:id/commands` if you show them |

### Rooms

| `t` | Channel | `d` |
| --- | --- | --- |
| `SPACE_ROOM_CREATE` | space or account | The room, with `space_id` and its overrides. Handle it as an upsert: it can name a room you already have. Subscribes you to the room (see [Subscriptions](#subscriptions)) |
| `SPACE_ROOM_UPDATE` | space or account | The room (name, topic, slowmode, position, encryption, voice limits) |
| `SPACE_ROOM_DELETE` | space or account | `{"space_id", "room_id"}`. On your own channel it can also mean you lost sight of the room, not that it is gone |
| `SPACE_ROOM_OVERRIDE_UPDATE` / `_DELETE` | space | `{"space_id", "room_id", "role_id", "allow", "deny"}` |
| `SPACE_ROOM_USER_OVERRIDE_UPDATE` / `_DELETE` | space | `{"space_id", "room_id", "user_id", "allow", "deny"}` |
| `WEBHOOKS_UPDATE` | room | `{"space_id", "room_id"}` - something about the room's [webhooks](/docs/rest/#webhooks) changed (one was created, edited, moved, had its URL reset or was deleted). It says only that, like Discord's: refetch `GET /rooms/:id/webhooks` if you show them. Sent to the room's viewers |
| `BRIDGE_CREATE` / `BRIDGE_UPDATE` | room | The [bridge summary](/docs/rest/#the-bridge-object) with `space_id` and `room_id`: the room was bridged, or a bridge was paused, resumed, disabled or renamed. Sent to the room's viewers - everyone may know what their room is bridged with. The driving bot also gets the full object on its feed |
| `BRIDGE_DELETE` | room | `{"id", "space_id", "room_id"}` - the bridge was removed |
| `ROOM_CREATE` | account | A PM or group PM you are in was opened - by someone else, or by you on another connection - or you were added to one (ahead of the notice in the room that says so). The room. Subscribes you to it |
| `ROOM_UPDATE` | account | A PM's name or settings changed |
| `ROOM_LEAVE` | account | `{"room_id"}` - you were removed from a group PM |
| `MESSAGE_ACK` | account | `{"room_id", "space_id"?, "message_id", "last_read_message_id"}` - your own read position moved (another session read the room) |
| `MESSAGE_MENTION_UPDATE` | account | `{"room_id", "space_id"?, "mention_count", "message_id"?}` - your mention badge for a room, as an absolute count: after a message mentioned a role you hold (`message_id` is that message; ignore the count if you have already read past it), after an edit started mentioning you (`message_id` likewise), or after a message that mentioned you was deleted or edited not to |
| `ROOM_NOTIFY_SETTINGS_UPDATE` | account | `{"room_id", "space_id"?, …}` - your notification setting for a room changed |

A room event goes to the space's channel only when nobody is kept out of the room; otherwise it goes to each member who can view it, on their own channel, with `space_id` in the payload.

Who can view a room can change without the room changing. When an override, the Section a room is synced to, or a member's roles change, when a role's View Room, Administrator or Manage Threads bit changes, or when a role is deleted, members who can view the affected rooms get `SPACE_ROOM_CREATE` and members who cannot get `SPACE_ROOM_DELETE`, which also ends their subscription to the room. A thread sent this way carries its `thread` block with the member's own `joined`; archived threads are not sent.

### Bridge feed

What a [bridge](/docs/rest/#bridges) copies to its platform. Only the bot that drives the bridge gets these, on its own connection, already filtered: messages of people who said no to bridges in that space are not there, nor the bridge's own messages, other bridges' or bots' and webhooks' unless the bridge's settings say so, system notices, threads, members of other instances, or anything from before the bridge existed (see [Bridges and privacy](/docs/rest/#bridges-and-privacy)). Copy from these, never from `MESSAGE_CREATE`.

| `t` | `d` |
| --- | --- |
| `BRIDGE_MESSAGE_CREATE` | `{"bridge_id", "room_id", "message", "reply_external"?}` - the [message](/docs/rest/#the-message-object) as a bot sees it; `referenced_message` is removed when its author is filtered out, and `reply_external: {"external_message_id", "part"}` is there when the message it answers has a copy on the platform |
| `BRIDGE_MESSAGE_UPDATE` | `{"bridge_id", "room_id", "message", "external": [{"external_message_id", "part"}]}` |
| `BRIDGE_MESSAGE_DELETE` | `{"bridge_id", "room_id", "message_id", "external": [...], "by_moderator"}` - sent whenever a copy is known, even for someone who opted out, so the copies can go |
| `BRIDGE_REACTION_ADD` / `BRIDGE_REACTION_REMOVE` | `{"bridge_id", "room_id", "message_id", "external", "user", "emoji"}` - `user` is the reactor's public user object |
| `BRIDGE_OPTOUT` | `{"bridge_id", "user_id", "external": [...]}` - someone switched to "don't copy my messages": the copies of theirs still in the map, to delete on the platform. The bridge never gets a list of who said no |
| `BRIDGE_PUPPET_BLOCK` / `BRIDGE_PUPPET_UNBLOCK` | `{"bridge_id", "puppet_id", "external_user_id"}` - a moderator blocked or unblocked a bridged user |
| `BRIDGE_UPDATE` / `BRIDGE_DELETE` | The full bridge (settings, state) / `{"id", "room_id"}` |

### Threads

Sent space-wide when everyone can view the parent channel, otherwise only to the members who can; a private thread's events go to its members alone. A thread is a room: its payloads carry `room_id` (the thread), `parent_id` and `space_id`.

| `t` | `d` |
| --- | --- |
| `THREAD_CREATE` | The thread room (type `6`, with its `thread` block, `parent_id` and `space_id`). A fresh thread's broadcast carries `newly_created: true` and the creator's `joined`; the same event goes to one person when they are added to a private thread, with their own `joined`. Subscribes you to the thread |
| `THREAD_UPDATE` | The thread room after a change (name, archive, lock, timer) |
| `THREAD_DELETE` | `{"space_id", "room_id", "parent_id"}` |
| `THREAD_MEMBERS_UPDATE` | `{"space_id", "room_id", "added_members": [{"user_id", "joined_at"}], "removed_member_ids", "member_count"}` |
| `THREAD_MEMBER_UPDATE` | To one user: `{"space_id", "room_id", "joined"}` - their own membership changed; `joined: true` subscribes them to the thread |

### Spaces and members

| `t` | Channel | `d` |
| --- | --- | --- |
| `SPACE_CREATE` | account | You created a space or were **added to one** (an invite redeemed elsewhere, a bot install, `spaces.join`). The space with its `roles`, `everyone_role_id` and `rooms`: every room you can see in it, active threads included, each as in [`READY.space_rooms`](#ready) - like Discord's `GUILD_CREATE` carrying its channels. Your connections are subscribed to the space and those rooms as it arrives. On a join it comes before the join notice (`MESSAGE_CREATE` in the system room) and your own `SPACE_MEMBER_ADD`, so both reach you |
| `SPACE_UPDATE` | space | The space's settings changed: the space, with `space_id`. May carry `roles` (the full list) after a change that reordered them, such as a bot install |
| `SPACE_DELETE` | space | `{"space_id"}` - the space is gone |
| `SPACE_LEAVE` | account | `{"space_id"}` - you were kicked, banned, or left from another session. For a ban it also has `reason: "banned"`, the space's `name`, and `space_ref`, which names the space in the [ban appeal](/docs/rest/#your-own-ban) endpoints |
| `SPACE_MEMBER_ADD` | space | The member's profile plus `space_id`, `role_ids`, `joined_at`, `bot`, `presence` (with their `activities`), and their space profile: `nick`, `space_avatar`, `space_banner`, `space_about_me`, `space_bio`, `space_pronouns` (each a string, or `null` for none) |
| `SPACE_MEMBER_REMOVE` | space | `{"space_id", "user_id"}` |
| `SPACE_MEMBER_UPDATE` | space | `{"space_id", "user_id", "role_ids", "nick", "space_avatar", "space_banner", "space_about_me", "space_bio", "space_pronouns"}` - roles or the space profile changed; always the full state, so replace all seven fields |
| `SPACE_TIMEOUT_UPDATE` | account | `{"space_id", "user_id", "until"}` - someone was [timed out](/docs/rest/#timeouts-time-out-members), or, with `until` `null`, no longer is. Sent to that person and to the members who hold Time Out Members; the latter also get `reason`, `created_at` and `by`. Nothing is sent when a timeout runs out: compare `until` with the clock |
| `SPACE_ROLE_CREATE` / `SPACE_ROLE_UPDATE` | space | The [role](/docs/rest/#the-role-object) |
| `SPACE_ROLE_DELETE` | space | `{"space_id", "role_id"}` |
| `SPACE_EMOJI_CREATE` / `SPACE_EMOJI_UPDATE` | space | The [emoji](/docs/rest/#the-emoji-object). A bulk upload sends one `SPACE_EMOJI_CREATE` per emoji |
| `SPACE_EMOJI_DELETE` | space | `{"space_id", "emoji_id"}` |
| `SPACE_EVENT_CREATE` / `SPACE_EVENT_UPDATE` | space or account | `{"space_id", "event_id", "room_id"?, "event"}` - the [event](/docs/rest/#events) without `rsvp`, which is nobody's business but yours. An event in a room not everyone can see goes to that room's viewers on their own channels. Handle both as an upsert. Changed counts arrive as an update a couple of seconds after the answers, several at once |
| `SPACE_EVENT_DELETE` | space or account | `{"space_id", "event_id"}` - the event was deleted, or you can no longer see it |
| `SPACE_EVENT_RSVP` | account | `{"space_id", "event_id", "rsvp"}` - you answered an event, or took your answer back (`null`), from another session |

### Account

| `t` | `d` |
| --- | --- |
| `PRESENCE_UPDATE` | `{"user_id", "presence": {"status": "online" \| "offline" \| …, "custom_status"?, "activities"?, "listening"?}}` for people you share a space or PM with. `activities` is what they are playing and `listening` what they are listening to (see [Activity](#activity)), for friends and space members only; absent means nothing, so replace the stored value rather than merging. Sent again when the status, the custom status or the activity changes. On a space's channel (the envelope's `space_id` names it) it is the view everyone gets, where `invisible` reads `offline` - your own presence included; your real status comes on your own channel, with no `space_id` |
| `USER_UPDATE` | A profile changed (display name, avatar, pronouns, …) - `{"user_id", "display_name", "avatar", "pronouns", …}`. With `"deleted": true` the account was deleted by an instance administrator: every profile field comes blank, and from then on it is a [deleted account](/docs/rest/#deleted-accounts) - show "Deleted User" wherever you hold it and drop it from friend lists |
| `USER_EMAIL_UPDATE` | `{"email", "verified_email"}` - your own account's address or its verification changed (a confirmed change, a change on an instance without email, an administrator's change, or a verification link opened). Only on your own channel, to your own sessions; never to anyone else, never to bots or other instances, and never inside `USER_UPDATE` |
| `USER_CONNECTIONS_UPDATE` | `{"user_id"}` - your own [connections](/docs/rest/#connections) changed (added, verified, re-checked, moved, removed, or the public page turned on or off): fetch `GET /users/@me/connections` again. Only on your own channel |
| `USER_SPACE_LAYOUT_UPDATE` | `{"layout", "updated_at"}` - one of your clients saved your [spaces list layout](/docs/rest/#spaces-list-layout-session-only) (rail order, folders): apply it unless a change of your own is still being saved. Only on your own channel |
| `SAVED_MESSAGE_UPDATE` / `SAVED_MESSAGE_REMOVE` | The [saved message](/docs/rest/#saved-messages-session-only) that was added or changed, or `{"message_id"}` of one taken off the list. Only on your own channel (people only) |
| `SAVED_MESSAGE_REMINDER` | The saved message whose reminder went off, never its text: fetch the message to show it |
| `SCHEDULED_MESSAGE_UPDATE` / `SCHEDULED_MESSAGE_REMOVE` | The [scheduled message](/docs/rest/#scheduled-messages-session-only) that was added or changed (a refusal included), or `{"id"}` of one that was sent or cancelled. Only on your own channel (people only) |
| `SCHEDULED_MESSAGE_DUE` | A scheduled message for an end-to-end encrypted room is due: send it from this device. Also look for `due` ones in the list after connecting |
| `RELATIONSHIP_REQUEST` / `RELATIONSHIP_ADD` / `RELATIONSHIP_REMOVE` | Friend requests, friendships, blocks and [ignores](/docs/rest/#ignoring-someone-session-only) (people only). `RELATIONSHIP_ADD` replaces the entry for its `user` and carries `user_ignored`; one with `type` `0` means only the ignore is left |
| `SESSION_REVOKED` | `{"reason"}` - this credential is dead: the account was banned from the instance (`"banned"`), signed out everywhere, deleted by an instance administrator (`"deleted"`) or by the person themselves (`"self_deleted"`) - it will never sign in again; a bot's token is gone with its application, or (for a bot) the token was reset. The socket is closed right after |
| `VOICE_STATE_UPDATE` | A voice state, with `room_id` and, in a space, `space_id`; `left: true` when it ended, with `moved_to` (a room id) when a moderator moved them. Raised hands and who is on stage in a [stage room](/docs/rest/#stage-rooms) come as this event too. In a space, sent to the space's channel only when nobody is kept out of the room, otherwise to the room's own channel (subscribe to it to hear a private room) and to the person it is about. `moved_to` names a room nobody else may see only to the person moved |
| `CALL_CREATE`, `CALL_UPDATE`, `CALL_DELETE` | A PM or group PM call started (ringing the others), its ringing list changed (`rerung: true` restarts the ringtone), or it ended |
| `TO_DEVICE`, `SESSION_ROTATE` | End-to-end encryption key traffic between devices. A bot can ignore these |
| `DEVICE_REVOKED` | `{"user_id", "device_id", "session_id"?}` - one of the account's [encryption devices](/docs/rest/#encryption-devices) was revoked. With `session_id`, that sign-in ended with it and its connections are closed right after |
| `KEY_BACKUP_UPDATE` | `{"action": "created" \| "deleted", "version"}` - the account's [key backup](/docs/rest/#key-backup-session-only) version was created or deleted (for `deleted`, the version that went). A device pinned to a version that is no longer current stops uploading to it and asks the user to confirm the new one with the recovery code, without waiting for its next upload to fail |

### Voice arrivals

For a join-to-create bot, handle `VOICE_STATE_UPDATE` when `change` is `joined` (a fresh join) or `moved` (arrival after a moderator move). Each arrival carries an opaque `arrival_id` that stays the same across duplicate deliveries. A move back to the lobby gets a new ID. The destination event includes `previous_room_id` only when the old room is visible to everyone in the space and its ID is available.

```js
const seen = new Set()
async function onVoiceState(state, lobbyId, createRoomAndMove) {
  if (state.room_id !== lobbyId || state.left) return
  if (state.change !== "joined" && state.change !== "moved") return
  if (!state.arrival_id || seen.has(state.arrival_id)) return
  seen.add(state.arrival_id)
  setTimeout(() => seen.delete(state.arrival_id), 60_000)
  await createRoomAndMove(state.user_id)
}
```

This example deduplicates for one minute in one process. Use shared storage for multiple workers. Check that the member is still in the lobby before moving them.

A same-room token refresh (`reconnected`) can change `session_id`. The original `joined_at` survives that refresh, moves and media toggles. Neither field identifies a new room arrival. Other changes include `self` (mute, deafen, camera or screen sharing), `media`, `moderation`, `permissions`, `stage`, `left` and `updated` (including snapshot repairs). Older instances may omit the new fields.

## Errors

Errors after the handshake arrive as `{"op": 8, "d": {"code", "message"}}` and never close the connection.

| Code | Meaning |
| --- | --- |
| `401` (handshake) | Missing, malformed or unknown credential |
| `4000` | The frame was not valid JSON |
| `4001` | Unknown `op` |
| `4002` | Invalid subscribe payload |
| `4003` | Invalid send payload or encoded `d` over 4,096 bytes |
| `4004` | `op 2` without a `space_id` |
| `4005` | `op 2` to a channel you have not subscribed to |
| `4007` | Invalid activity (`op 9`): more than one entry, a `type` other than `playing`, or a name that is empty or longer than 128 characters once cleaned - see [Activity](#activity) |
| `4403` | A subscribe (`op 1`) to a space or room you cannot access. Nothing else changes; the connection stays open |

An `op 2` frame over the rate limit returns `4029`. The gateway skips the broadcast and keeps the connection open. An `op 9` report over its budget is not dropped: the latest one is applied when the next token frees, also without an error.
