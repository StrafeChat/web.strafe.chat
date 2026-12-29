---
title: Bots
description: From a bot token to a running bot - connecting to the gateway, answering messages, mentions, replies, reactions, attachments, embeds, encryption, and complete Node.js and Python examples.
---

# Bots

A bot is an application's bot account: a member of the spaces it was added to, driven by a program instead of a person. It talks to the same API and gateway the Strafe client does, with `Authorization: Bot <token>`.

The shape of every bot is the same:

1. **Connect** to the gateway with the bot token. The first frame is `READY`: the bot's user, every space it is in with their roles, every room in those spaces, and its private messages.
2. **Listen** for events - `MESSAGE_CREATE` when someone posts, `SPACE_CREATE` when the bot is added somewhere new, and so on. A bot is subscribed to everything it can see from the start, and to every space, room and thread it gains while connected; there is no subscription bookkeeping.
3. **Act** through REST: post a message, add a reaction, kick a member, create an invite.

For anything people ask a bot to do, declare [commands](/docs/commands/) instead of looking for `!word` in messages: people can discover them, the values arrive checked, and the bot reads nothing that was not meant for it.

## Before you start

- Create an application and add a bot in **Settings → Developers** ([Applications](/docs/applications/)). Keep the token.
- Add the bot to a space you manage with **Add to a space**, or open an [install link](/docs/applications/#install-links).
- Pick a room whose encryption is **off**. Space text rooms are plain by default; a room with a lock icon in the client is end-to-end encrypted, where a bot reads no messages and only answers commands (see [Encryption](#encryption-and-what-a-bot-can-see)).

This instance: API <code data-instance="api">https://your-instance.example/api</code>, gateway <code data-instance="gateway">wss://your-instance.example/gateway/events</code>.

## A complete bot in Node.js

Replies "pong" to anyone who says `!ping`. Needs Node 18+ and the `ws` package (`npm install ws`).

```js
import WebSocket from 'ws';

const TOKEN = process.env.BOT_TOKEN;
const API = process.env.STRAFE_API;         // e.g. https://chat.example.org/api
const GATEWAY = process.env.STRAFE_GATEWAY; // e.g. wss://chat.example.org/gateway/events

const headers = { Authorization: `Bot ${TOKEN}`, 'Content-Type': 'application/json' };

async function send(roomId, body) {
  const res = await fetch(`${API}/rooms/${roomId}/messages`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`send failed: ${res.status} ${await res.text()}`);
  return res.json();
}

let me = null;

function connect() {
  const ws = new WebSocket(GATEWAY, { headers: { Authorization: `Bot ${TOKEN}` } });

  ws.on('message', async (raw) => {
    const frame = JSON.parse(raw);
    if (frame.op === 4) {                       // READY
      me = frame.d.user;
      console.log(`online as ${me.username}, in ${frame.d.spaces?.length ?? 0} spaces`);
      return;
    }
    if (frame.op !== 3) return;                 // EVENT
    const { t, d } = frame.d;
    if (t === 'MESSAGE_CREATE' && d.plaintext === '!ping' && d.sender_id !== me.id) {
      await send(d.room_id, { plaintext: `pong, <@${d.sender_id}>!`, reply_to_id: d.id });
    }
    if (t === 'SESSION_REVOKED') console.log('token reset - stopping');
  });

  ws.on('close', (code) => {
    console.log(`gateway closed (${code}); reconnecting in 5s`);
    setTimeout(connect, 5000);
  });
  ws.on('error', (err) => console.error('gateway error', err.message));
}

connect();
```

The same bot in Python (`pip install websockets requests`):

```python
import asyncio, json, os, requests, websockets

TOKEN = os.environ["BOT_TOKEN"]
API = os.environ["STRAFE_API"]
GATEWAY = os.environ["STRAFE_GATEWAY"]
HEADERS = {"Authorization": f"Bot {TOKEN}"}

def send(room_id, plaintext, reply_to=None):
    body = {"plaintext": plaintext}
    if reply_to:
        body["reply_to_id"] = reply_to
    r = requests.post(f"{API}/rooms/{room_id}/messages", json=body, headers=HEADERS, timeout=10)
    r.raise_for_status()
    return r.json()

async def main():
    while True:
        try:
            async with websockets.connect(GATEWAY, additional_headers=HEADERS) as ws:
                me = None
                async for raw in ws:
                    frame = json.loads(raw)
                    if frame["op"] == 4:
                        me = frame["d"]["user"]
                        print("online as", me["username"])
                    elif frame["op"] == 3:
                        t, d = frame["d"]["t"], frame["d"]["d"]
                        if t == "MESSAGE_CREATE" and d.get("plaintext") == "!ping" and d["sender_id"] != me["id"]:
                            send(d["room_id"], f"pong, <@{d['sender_id']}>!", reply_to=d["id"])
        except Exception as e:
            print("gateway error:", e, "- reconnecting in 5s")
            await asyncio.sleep(5)

asyncio.run(main())
```

Both examples do the three things every bot must: authenticate with the `Bot` header (on the WebSocket handshake **and** on REST calls), ignore their own messages, and reconnect when the socket drops.

## Receiving messages

`MESSAGE_CREATE` carries the full message ([shape](/docs/rest/#the-message-object)). The fields a bot usually looks at:

| Field | |
| --- | --- |
| `room_id` | Where it was posted - use it to reply |
| `space_id` | The space that room is in. Absent in a private message or group PM |
| `sender_id` | Who posted it. `"0"` for system notices (joins, leaves), which also carry `system_type` |
| `plaintext` | The text, when the room is not encrypted. In encrypted rooms only the bot's own answers have it |
| `mentions`, `mention_roles`, `mention_everyone` | Who the message pings (user ids, role ids) |
| `mention_here` | `true` beside `mention_everyone` when the message says `@here`: it pinged only the members who were online. Absent for an `@everyone` |
| `reply_to_id` | The message it replies to, if any |
| `attachments` | Uploaded files, each with `id`, `filename`, `url`, `content_type`, `size` and image dimensions |
| `embeds` | A bot's rich embeds, always an array (empty when there are none) - see [Embeds](/docs/embeds/#receiving-embeds) |
| `components` | A bot's [buttons and menus](/docs/commands/#buttons-and-menus), always an array too |

`MESSAGE_UPDATE` carries the edited message and `MESSAGE_DELETE` just `{room_id, space_id, message_id}`, with `expired: true` when the room's [retention](/docs/rest/#message-retention) deleted it and not a person. Reactions arrive as `MESSAGE_REACTION_ADD` / `MESSAGE_REACTION_REMOVE` with `{room_id, space_id, message_id, user_id, emoji}` (`space_id`, as everywhere, only for a room in a space).

To know *which space* a message belongs to, read `space_id` - on the payload (`frame.d.d.space_id`) or the event envelope (`frame.d.space_id`); both are absent for a private message or group PM. The envelope's `room_id` and the payload's name the room. See [Gateway › Event envelope](/docs/gateway/#event-envelope).

## Sending messages

`POST /rooms/:id/messages` with a JSON body. The bot needs **View Room** and **Send Messages** in that room, and **Embed Links** to send embeds there (see [Permissions](/docs/permissions/)).

```json
{
  "plaintext": "Deploy finished ✅ <@2102223172425220096> take a look at <#2102443061534523392>",
  "reply_to_id": "2105141774585434112",
  "mentions": ["2102223172425220096"],
  "attachments": ["2105150001234567890"]
}
```

| Field | |
| --- | --- |
| `plaintext` | The text. Markdown as the client renders it (bold, italic, code, links). Required unless attachments or embeds are sent |
| `reply_to_id` | Reply to a message in the same room |
| `mentions` | Only read in an end-to-end encrypted room. Elsewhere the text decides who is notified: write `<@id>` in it |
| `mention_roles` | Likewise: write `<@&id>` in the text. Only mentionable roles ping |
| `mention_everyone` | Likewise: write `@everyone` in the text, or `@here` to ping only the members who are online. Both need the **Mention @everyone** permission, otherwise nobody is pinged |
| `attachments` | Ids returned by the upload endpoint (below), at most a handful per message |
| `embeds` | Up to 10 rich embeds - cards with a title, description, fields, images and a footer. Bots only, plain rooms only; see [Embeds](/docs/embeds/) |
| `components` | Up to 5 rows of buttons or menus. Bots only, plain rooms only; see [Buttons and menus](/docs/commands/#buttons-and-menus) |

The response is the created message (`201`). In a room with **slowmode**, sending too soon returns `429` with `{"error": "slowmode is on in this channel", "retry_after": 12}`.

### Formatting

| Write | Renders as |
| --- | --- |
| `<@2102223172425220096>` | A user mention (pings them) |
| `<@&2102226824779005952>` | A role mention (pings the role if it is mentionable) |
| `<#2102443061534523392>` | A room link |
| `<:blobby:2102443078081052672>` | A custom emoji of a space the message is posted in |
| `<a:party:…>` | An animated custom emoji |
| `**bold**`, `*italic*`, `` `code` ``, ```` ``` ```` fences, `> quote`, `[text](https://…)` | Markdown |

### Attachments

Upload first, then reference the id in the message:

```bash
curl -X POST <API>/rooms/ROOM_ID/attachments \
  -H "Authorization: Bot $BOT_TOKEN" \
  -F "file=@chart.png" -F "width=1280" -F "height=720"
```

The response is the attachment record; put its `id` in the message's `attachments`. An uploaded file must be used by a message from the same bot in the same room. `width`/`height` are optional hints for images so clients can reserve space before the image loads. Uploads are only possible when the instance has its object store configured (it is on a standard deployment). An uploaded image can also be shown inside an embed, as `attachment://chart.png` ([Embeds › Images](/docs/embeds/#images)).

### Embeds

Add `embeds` to show cards under the message - a status board, a search result, a chart:

```json
{
  "embeds": [{
    "title": "All systems normal",
    "color": 3066993,
    "fields": [{ "name": "API", "value": "42 ms", "inline": true }, { "name": "Gateway", "value": "18 ms", "inline": true }],
    "footer": { "text": "status bot" },
    "timestamp": "2026-11-02T18:30:00Z"
  }]
}
```

The object, its limits, how images are served and examples are on the [Embeds](/docs/embeds/) page.

### Editing and deleting

`PATCH /rooms/:id/messages/:msg_id` with `{"plaintext": "…"}` edits one of the bot's own messages; `"embeds"` in the same body replaces its embeds (`[]` removes them, leaving the key out keeps them), `"components"` its buttons and menus likewise, and any of them may be sent alone. `DELETE /rooms/:id/messages/:msg_id` deletes it; with **Manage Messages** the bot can delete anyone's.

### Reactions and typing

- `PUT /rooms/:id/messages/:msg_id/reactions/:emoji` adds the bot's reaction; `DELETE` removes it. `:emoji` is a URL-encoded unicode emoji (`%F0%9F%91%8B` for 👋) or `custom:<emoji id>`.
- `GET /rooms/:id/messages/:msg_id/reactions/:emoji` lists who reacted.
- `POST /rooms/:id/typing` shows the bot as typing for a few seconds (at most one indicator per 5 seconds is broadcast).

## Being added to a space

When someone installs the bot, each of its connections receives `SPACE_CREATE` on its own channel: the space, its roles, and `rooms` - every room the bot can see there, in the same form as `READY.space_rooms`. The gateway subscribes the connection to the space and those rooms as the event arrives, so the new space's messages and member events reach the bot from then on with nothing to send - starting with the `SPACE_UPDATE` that follows it, carrying the space's roles reordered around the bot's managed role. Rooms created later, rooms the bot is let into, and threads arrive as `SPACE_ROOM_CREATE` / `THREAD_CREATE` and are subscribed the same way. (`op 1` is still there for a channel the bot dropped itself with `op 5` - see [Gateway › Subscriptions](/docs/gateway/#subscriptions).)

`SPACE_LEAVE` (kicked, banned, or the space was deleted → `SPACE_DELETE`) means the bot is out. Its managed role is removed with it.

## Permissions

The bot's permissions are its roles' permissions, resolved per room exactly as for a person: the space-wide mask, then the room's overrides. Every permission it might need must be granted by whoever installs it (the `permissions` value in the install link) or by a space admin afterwards, in the roles editor. A bot can never be handed more than the installer holds.

What a bot usually asks for:

| Bot does | Needs |
| --- | --- |
| Read and post | View Room, Send Messages, Read Message History (`1 + 2 + 4 = 7`) |
| Post embeds | Embed Links (`1073741824`) |
| React | Add Reactions (`8`), Use External Emojis (`16`) |
| Moderate | Manage Messages (`64`), Kick Members (`512`), Ban Members (`1024`) |
| Make invites | Create Invite (`8192`) |
| Give members roles | Manage Roles (`128`), and its role placed above the roles it gives - see [Giving people roles](#giving-people-roles) |
| Manage rooms | Manage Rooms (`256`) |

Add the values together for the `permissions` parameter. The full table, and how overrides and hierarchy apply, is on the [Permissions](/docs/permissions/) page.

## Giving people roles

Verification bots, reaction roles, level rewards: a bot with **Manage Roles** (`128`) can give members roles and take them away. It follows the same rule as a person, Discord's: **a bot can only give out or take away roles below its own highest role.** Whose roles they are does not matter - the bot can give a role to the space owner, or to someone ranked above it - only where the role sits.

The bot's highest role is normally its managed role, and that starts at the **bottom**: position 1, just above `@everyone`, below every role the space already had. So straight after an install the bot can give out nothing that existed before it. Someone with Manage Roles fixes that once, in **Space settings → Roles**: drag the bot's role (it has a robot badge) **above the roles it should hand out**. Roles the bot creates itself (`POST /spaces/:id/roles`) go in at position 1, below its own role, so it can give those out right away.

| To | Call |
| --- | --- |
| Give a member one role | `PUT /spaces/:id/members/:userId/roles/:roleId` → `204` |
| Take one role away | `DELETE /spaces/:id/members/:userId/roles/:roleId` → `204` |
| Set all of a member's roles | `PUT /spaces/:id/members/:userId/roles` with `{"role_ids": [...]}` → `204` |

Prefer the single-role calls. Each is one atomic change, so two bots - or a bot and a moderator - changing different roles of the same person at once cannot undo each other, and giving a role someone already has (or removing one they lack) is a harmless `204`. That holds on every instance once the space's origin is up to date; in a space mirrored from an older origin the single-role calls fall back to a full-list write there. The full-list form replaces every role it may change with the list you send.

```js
// Give the member the "Verified" role. The bot's own role must sit above it.
const res = await fetch(`${API}/spaces/${spaceId}/members/${userId}/roles/${verifiedRoleId}`, { method: 'PUT', headers });
if (res.status === 403) console.log('move my role above "Verified" in Space settings → Roles');
```

A role at or above the bot's highest role is refused with `403` and `{"error": "cannot manage a role or member at or above your own highest role"}` - nothing is written, and the way out is moving the bot's role up. A managed role, the bot's own or another bot's, is never assignable (`400` `this role belongs to a bot and cannot be deleted or assigned`). To check before calling, compare positions: `GET /spaces/:id/roles` (or the space's `roles` in `READY`) has every role's `position`, and `GET /spaces/:id/members/@me` the bot's own `roles`. See [REST › Members](/docs/rest/#members) and [Permissions › Hierarchy](/docs/permissions/#hierarchy).

## Encryption and what a bot can see

Strafe is end-to-end encrypted where it matters: **private messages between people are E2EE by default**, and any space text room can be switched to E2EE by its admins. Encryption is done by the members' devices, which never give a bot a key.

A bot can be in an encrypted room, and people can use it there. **It never reads what they write:**

- `MESSAGE_CREATE` arrives with `ciphertext` and no `plaintext`, live and in history. Messages from before encryption was turned on, and what other bots answered, arrive with neither.
- [Commands, buttons, menus and forms](/docs/commands/) work. The bot gets what the person picked or filled in, which is not end-to-end encrypted, and their client says so before they send it.
- Commands on a message (type `3`) are not offered there: they would hand the bot the message.
- An answer to an interaction is the only thing the bot can post. It is stored as `plaintext`, may have embeds and components but no files, and people see "Not encrypted" beside it. The bot can edit or delete it later.
- Anything else it posts is refused: `409` with `"code": "room_encrypted"`.

`GET /rooms/:id` and every room in `READY` carry `e2ee_enabled`. Check it before posting.

What this protects against: a bot, whoever runs it, and an instance reading what people write to each other. What it does not: the instance and the bot know who used which command, with what, and what was answered, and a bot in the room sees who writes and when.

**PMs with a bot are plaintext**, as on Discord, so a bot can read and answer them - see [Private messages](#private-messages). Group PMs stay encrypted and never have a bot in them.

This is by design, not a gap to work around: a room that promises end-to-end encryption must not have a server-side reader in it.

## Private messages

A bot can PM people, the way a Discord bot DMs a user: open the PM with `POST /rooms` and `{"recipient_id": "…"}`, then post in it like any room. A PM with a bot is **not end-to-end encrypted** (`e2ee_enabled: false`): a bot holds no keys for text, so an encrypted one could never be answered. People see a **BOT** tag, an unlocked badge and a line saying so; their PMs with each other stay encrypted. A PM with a bot that was opened before this is switched to plaintext the next time either side opens it (`ROOM_UPDATE`); its older messages stay encrypted.

A bot may **start** a PM only with someone who:

- shares a space with it (on an instance with open PMs too - a bot never reaches strangers),
- has not turned off **Allow PMs from bots** in Settings > Privacy, and
- has no block between them.

Otherwise `POST /rooms` answers `403` with the reason: `you can only message friends and people you share a space with`, `you cannot message this user`, `this user does not accept messages from bots`, or `bots cannot message other bots`. Anyone can open a PM with a bot by the usual rules, and the bot can always answer in a PM that already exists. Bots are never in group PMs: creating one with a bot, or adding a bot, is `403` `bots cannot be in group PMs`. Opening PMs is limited to 10 a minute.

The person may live on another instance: use the user id your bot knows them by, as anywhere else. Their instance is asked before the PM opens, because it holds their setting and their blocks, so the request can take a little longer and can answer `502`: `the other instance could not be reached - try again later`, or `the other instance does not support PMs with bots from other instances yet` when it runs an older version. Nothing was opened in either case. What is said in that PM is readable by both instances.

## Presence and rate limits

- A bot shows as **online** while it holds at least one gateway connection and goes offline shortly after the last one closes.
- A bot can show **"Playing …"** under its name, the same way the desktop app shows the game someone is playing: send `op 9` on its gateway connection, `{"op": 9, "d": {"activities": [{"type": "playing", "name": "with the docs"}]}}`, and `{"op": 9, "d": null}` to clear it. It lasts as long as that connection, so send it again after every reconnect. One activity at most, a name of 1 to 128 characters, a burst of 5 reports and then one every 12 seconds; see [Gateway › Activity](/docs/gateway/#activity).
- The gateway allows a burst of 20 client frames and refills one every 250 ms; REST endpoints have their own limits ([REST › Rate limits](/docs/rest/#rate-limits)). Back off on `429` and honour `Retry-After`.
- The gateway pings every 54 seconds and closes a connection that does not answer within 60 seconds; every WebSocket library answers pings for you. See [Gateway › Heartbeat](/docs/gateway/#heartbeat).

## Bot etiquette on a federated network

Instances federate: a space on this instance may have members from other instances, and their messages reach your bot like any other. Your bot can also be in spaces hosted on other instances. It sees them in `READY` and gets their messages from this instance's gateway, and posts into them through this instance's REST API; one token and one connection cover them all. The hosting instance applies the permissions the installer could grant.

Anyone who manages a space can add a **public** bot, wherever their account is. On this instance that is your normal install link. People on another instance add it from there: on their Discover page when your listing is shared, from the bot's profile, or with a link to their own instance that names the bot by its home:

```text
https://their-instance.example/oauth2/authorize?client_id=CLIENT_ID@<this instance's federation domain>&scope=bot&permissions=…
```

Their consent screen says which instance the bot runs on and what it will receive. A few things to know:

- `scope` must be exactly `bot`, with no `redirect_uri`: signing in with an application works only on the instance it is registered on.
- All the instances involved need a version that supports this; an older one is named in the error.
- The bot can join voice rooms in a space hosted elsewhere, still end-to-end encrypted; the call runs on the hosting instance's media server, so the bot must be able to reach that one ([Bots in voice](/docs/rest/#bots-in-voice)).
- It can PM people it shares a space with, whichever instance they are on ([Private messages](#private-messages)).
- Turning **Public bot** off stops new installs everywhere; it does not remove the bot from spaces it is in.
