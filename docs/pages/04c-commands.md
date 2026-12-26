---
title: Commands
description: Slash commands, menu commands, buttons, select menus and forms for bots - declaring commands with typed options, receiving interactions, answering for everyone or for one person, autocomplete, who may use what, and all of it across instances.
slug: commands
---

# Commands

A **command** is something a bot declares. People find it by typing `/`, or in the menu of a person or a message; the client asks for what the command needs, and the bot gets typed values. The bot does not have to read any messages.

Objects and numbers follow Discord's where both have the thing, so command builders of Discord libraries mostly work as they are.

Besides commands, a bot can put [buttons and menus](#buttons-and-menus) on its messages and ask someone to fill in a [form](#forms). What people do with those reaches it the same way, as an interaction.

[strafe.js](https://github.com/StrafeChat/strafe.js) has builders and interaction classes for all of this.

## Declaring commands

`PUT /applications/:id/commands` with the whole list, using the bot's token (`Authorization: Bot <token>`; the application id is the bot's user id) or the session of the application's owner:

```json
[
  {
    "type": 1,
    "name": "roll",
    "description": "Roll some dice",
    "options": [
      { "type": 4, "name": "sides", "description": "Sides per die", "required": true, "min_value": 2, "max_value": 1000 },
      { "type": 5, "name": "secret", "description": "Show the result only to you" }
    ]
  },
  { "type": 3, "name": "Save as quote" }
]
```

The answer is the list with each command's `id`, `application_id` and `version`. A command that keeps its `type` and `name` keeps its id, and with it the settings spaces made for it, so a bot can send the list at every start.

| Route | |
| --- | --- |
| `GET /applications/:id/commands` | The declared commands |
| `PUT /applications/:id/commands` | Replace them all |
| `POST /applications/:id/commands` | Add one, or replace the one with its type and name |
| `DELETE /applications/:id/commands/:commandId` | Delete one |

Commands are the same in every space. An application has at most 100 slash commands, 5 for people and 5 for messages.

### The command object

| Field | Type | |
| --- | --- | --- |
| `type` | integer | `1` slash command (default), `2` in a person's menu, `3` in a message's menu |
| `name` | string | 1 to 32. A slash command: letters of any script, digits, `-` and `_`, stored in lower case. A menu command: any characters |
| `description` | string | 1 to 100. Slash commands only |
| `options` | array | Up to 25. Slash commands only |
| `default_member_permissions` | string or null | What a member needs until the space decides otherwise, a decimal string of [permission bits](/docs/permissions/). `null` is everyone, `"0"` administrators only |
| `pm_permission` | boolean | Whether it also works in a PM with the bot (default `true`) |

### Options

| `type` | Takes | `value` the bot gets |
| --- | --- | --- |
| `1` / `2` | A subcommand / a group of subcommands, with `options` of their own | - |
| `3` | Text (`min_length`, `max_length`, up to 6000) | string |
| `4` / `10` | A whole number / a number (`min_value`, `max_value`) | number |
| `5` | Yes or no | boolean |
| `6` / `7` / `8` | A person / a room (`room_types` limits which) / a role | id |
| `9` | A person or a role | id |

- `name` and `description` are required, `required: true` options come first.
- Text and number options can have up to 25 `choices` (`{"name", "value"}`), or `autocomplete: true`; not both.
- A command holds either subcommands and groups or plain options, not both. A group holds only subcommands.

## Receiving an interaction

When someone uses a command the bot gets [`INTERACTION_CREATE`](/docs/gateway/#commands) on its gateway connection:

```json
{
  "id": "2135800000000000001",
  "type": 2,
  "application_id": "2100000000000000001",
  "room_id": "2130000000000000003",
  "space_id": "2130000000000000001",
  "user": { "id": "2100000000000000007", "username": "alice", "display_name": "Alice" },
  "member": { "role_ids": ["2130000000000000005"], "nickname": "", "permissions": "1436786719" },
  "app_permissions": "1073741827",
  "data": {
    "id": "2135700000000000001",
    "name": "roll",
    "type": 1,
    "options": [{ "name": "sides", "type": 4, "value": 6 }]
  }
}
```

- `type` is `2` for a command, `3` for a [button or menu](#buttons-and-menus), `4` for [autocomplete](#autocomplete) and `5` for a [form](#forms).
- `space_id`, `member` and `app_permissions` are absent in a PM. `permissions` and `app_permissions` are decimal strings, for this room.
- `data.resolved` holds what the ids stand for: `users`, `members`, `roles`, `rooms` (id, name, type), and for a message command `messages`.
- `data.target_id` is the person or message a menu command was used on. The bot gets that one message, whether or not it could read it by itself.

A bot that would rather not hold a connection open gets the same objects as signed HTTP requests, and can answer in the response: see [HTTP endpoint](/docs/http-endpoint/).

The instance has checked the values against the command's options and that the person may use the command there.

## Answering

`POST /interactions/:id/callback` with the bot's token. Do it within a few seconds: after about six, the person is told that the bot didn't answer. An interaction can be answered for 15 minutes.

```json
{ "type": 4, "data": { "plaintext": "You rolled 5." } }
```

| `type` | |
| --- | --- |
| `4` | A message. `data` takes `plaintext`, [`embeds`](/docs/embeds/), [`components`](#buttons-and-menus), `attachments` (uploaded ids) and `ephemeral`. The answer is the message |
| `5` | "Working on it…": the message follows. `data.ephemeral` decides now who will see it. `204` |
| `6` | Buttons and menus: seen, nothing to say for now. The message stays as it is; a later `PATCH` of `@original` changes it. `204` |
| `7` | Buttons and menus: change the message that was pressed. `data` is an edit: what it leaves out stays. The answer is the message |
| `8` | Suggestions, for autocomplete. `204` |
| `9` | Open a [form](#forms). `204` |

| Route | |
| --- | --- |
| `PATCH /interactions/:id/messages/@original` | Change the first answer, or give the one a type `5` promised. After a type `6` or `7`, the message that was pressed |
| `DELETE /interactions/:id/messages/@original` | Take it back |
| `POST /interactions/:id/messages` | Another message. After a type `5`, the first one is the answer that was promised |

The answer is an ordinary message of the bot, so it needs the permissions any message does. It carries `interaction` (`{"id", "type", "name", "user_id", "user"}`), and clients show "Alice used /roll" above it. The instance sets that field; a bot cannot claim it for another message.

### Only for the person who asked

With `ephemeral: true` only that person sees the answer. It is stored nowhere: it is gone when they reload, and it cannot have attachments. A `PATCH` changes the parts it names (`plaintext`, `embeds`, `components`; `[]` clears a list) and leaves the others.

## Buttons and menus

A bot's message can carry `components`: up to five rows, each with one to five buttons or a single menu. They go beside the message's text, embeds or files, never alone, and work wherever a bot sends a message: `POST /rooms/:id/messages`, an edit, or an answer. Only bots can send them, and in end-to-end encrypted rooms only with an answer.

```json
{
  "plaintext": "Saturday in the garden: who is coming?",
  "components": [
    { "type": 1, "components": [
      { "type": 2, "style": 3, "label": "Going", "emoji": "✅", "custom_id": "rsvp:yes" },
      { "type": 2, "style": 2, "label": "Not this time", "custom_id": "rsvp:no" },
      { "type": 2, "style": 5, "label": "Rules", "url": "https://example.com/rules" }
    ] },
    { "type": 1, "components": [
      { "type": 3, "custom_id": "days", "placeholder": "Which days?", "max_values": 2, "options": [
        { "label": "Saturday", "value": "sat", "description": "From ten" },
        { "label": "Sunday", "value": "sun" }
      ] }
    ] }
  ]
}
```

| `type` | |
| --- | --- |
| `1` | A row, with `components` |
| `2` | A button: `style`, `label` (up to 80), `emoji`, `custom_id`, `disabled`. It needs a label or an emoji. `style` is `1` primary, `2` secondary (default), `3` success, `4` danger or `5` a link, which has a `url` (http or https) instead of a `custom_id` and tells the bot nothing |
| `3` | A menu of your own `options`: 1 to 25 of `label`, `value` (unique), `description` (each up to 100), `emoji` and `default` |
| `5` / `6` / `7` / `8` | A menu of people / roles / people and roles / rooms (`room_types` limits which) |

- `custom_id` is yours, 1 to 100 characters, and unique in the message. It comes back when the thing is pressed.
- Menus also take `placeholder` (up to 150), `disabled`, `min_values` (0 to 25) and `max_values` (1 to 25); both are 1 unless you say otherwise.
- `emoji` is a string, as in a reaction: the emoji itself, or `custom:<id>` for a space's own.
- In an edit, `components` replaces them all, `[]` removes them, and leaving the key out keeps them.
- A refused one answers `400` `invalid_component`, with the `path` of the field, such as `components[0].components[1].label`.

### When something is pressed

The bot gets an [`INTERACTION_CREATE`](#receiving-an-interaction) of `type` `3`. `message` is the message it was on:

```json
{
  "type": 3,
  "data": { "custom_id": "days", "component_type": 3, "values": ["sat", "sun"] },
  "message": { "id": "2135800000000000009", "plaintext": "Saturday in the garden: who is coming?" }
}
```

`values` is what was picked in a menu; for people, roles and rooms those are ids, and `data.resolved` holds what they stand for. Answer like a command, or with type `6` or `7`. A new message for everyone becomes a reply to the one that was pressed.

Everyone who can read the message can press what is on it, also without Send Messages. If a button is only for some, look at `user` or `member` and answer the others with an ephemeral message.

A button on an [ephemeral answer](#only-for-the-person-who-asked) works for a day, or until the person reloads. The answer is stored nowhere, so `message` then has only its `id`, `room_id`, `components` and `ephemeral: true`.

## Forms

A form is a window with up to five text fields. Answer a command, a button or a menu with it:

```json
{
  "type": 9,
  "data": {
    "custom_id": "report",
    "title": "Report a problem",
    "components": [
      { "type": 1, "components": [{ "type": 4, "custom_id": "what", "label": "What is wrong?", "max_length": 100 }] },
      { "type": 1, "components": [{ "type": 4, "custom_id": "more", "label": "Tell us more", "style": 2, "required": false }] }
    ]
  }
}
```

`title` is 1 to 45 characters. Each row holds one text field (`type` `4`): `custom_id`, `label` (1 to 45), `style` (`1` one line, `2` several), `placeholder` (up to 100), `value` to start with, `min_length`, `max_length` (up to 4000) and `required` (`true` unless you say otherwise).

Opening it has to be the first answer, so do it at once. When it is sent the bot gets a new interaction of `type` `5`:

```json
{
  "type": 5,
  "data": {
    "custom_id": "report",
    "components": [
      { "type": 1, "components": [{ "type": 4, "custom_id": "what", "value": "Slugs" }] },
      { "type": 1, "components": [{ "type": 4, "custom_id": "more", "value": "" }] }
    ]
  }
}
```

`message` is there when the form came from a button or menu, with only its `id` and `room_id`; type `6` and `7` then change that message. A form cannot be answered with another form. The bot does not hear of a form that is closed instead, and one can be sent for an hour.

What is written goes to the bot and is stored nowhere on the way. Clients say so, and say never to put a password in one: do not ask for any.

## Autocomplete

While someone types an option with `autocomplete`, the bot gets an interaction of `type` `4`. The option being typed has `focused: true` and its value so far, as text; other options may be missing. Answer with up to 25 choices:

```json
{ "type": 8, "data": { "choices": [{ "name": "Tomato", "value": "tomato" }] } }
```

Suggestions are only that. The person can send something else, so check the value again.

## Who can use a command

A member can use a command when the bot is in the space and can see the room, the member can send messages there, and the space allows it. People with **Manage Space** decide that in Space settings, Bots: for the whole bot and for each command, on or off, for which roles, and in which rooms. Both have to allow it. Choosing roles for a command replaces its `default_member_permissions`. Administrators can use every command that is switched on, in any room.

| Route | |
| --- | --- |
| `GET /spaces/:id/bots/:botId/commands` | *Manage Space.* `{"commands", "settings"}` |
| `PUT /spaces/:id/bots/:botId/commands` | *Manage Space.* The `settings` object, whole. `204` |

```json
{
  "enabled": true, "role_ids": [], "room_mode": "", "room_ids": [],
  "commands": {
    "2135700000000000001": { "enabled": true, "role_ids": ["2130000000000000005"], "room_mode": "only", "room_ids": ["2130000000000000003"] }
  }
}
```

`room_mode` is `""` (every room), `"except"` or `"only"`, about `room_ids`. A change is recorded in the audit log (`command_settings_update`) and sends `SPACE_COMMANDS_UPDATE` to the space.

These settings are about commands. Buttons and menus are for everyone who can read the message they are on.

Bots cannot use commands or press anything.

## In encrypted rooms

A bot reads no messages in an end-to-end encrypted room, but people can use its commands, buttons, menus and forms there. What they fill in and what the bot answers is not encrypted. Differences:

- Commands on a message are left out of `GET /rooms/:id/commands` and refused with `room_encrypted`, since the bot would get the message.
- Answers cannot have files (`400`).
- An answer is the only message a bot can post there, and it can edit it afterwards.

A manager can keep a bot's commands out of a room under Space settings → Bots. See [Encryption and what a bot can see](/docs/bots/#encryption-and-what-a-bot-can-see).

## For clients

`GET /rooms/:id/commands` is what you may use in a room: `{"bots": [{"bot", "commands"}]}`. To use one, `POST /rooms/:id/interactions` with a session (`202`, `{"id"}`):

```json
{
  "type": 2,
  "bot_id": "2100000000000000001",
  "command_id": "2135700000000000001",
  "version": "2135700000000000002",
  "options": [{ "name": "sides", "value": 6 }]
}
```

A menu command has `target_id` instead of `options`; a subcommand is an option with `options` of its own; autocomplete is `type` `4` with one option `focused`. What happens next arrives as [`INTERACTION_RESPONSE`](/docs/gateway/#commands). Refetch the commands on `SPACE_COMMANDS_UPDATE` and on `command_changed`.

Pressing something, and sending a form, go to the same route:

```json
{ "type": 3, "bot_id": "2100000000000000001", "message_id": "2135800000000000009", "custom_id": "days", "component_type": 3, "values": ["sat"] }
```

```json
{ "type": 5, "bot_id": "2100000000000000001", "interaction_id": "2135800000000000011", "token": "…", "fields": { "what": "Slugs" } }
```

On an ephemeral message, send its `component_token` as `token` in place of `message_id`. For a form, `token` is the form's and `interaction_id` the interaction it was the answer to. Tokens are the instance's: hand them back as they came.

Limits per account: 10 commands, 20 presses and forms, and 40 completions in 10 seconds.

## Errors

| `code` | Status | |
| --- | --- | --- |
| `invalid_command` | 400 | A declared command breaks a rule; `path` says where |
| `too_many_commands` | 400 | Over the limits above |
| `command_needs_more` | 403 | You can only choose who uses a command whose default permissions you hold yourself |
| `invalid_option` | 400 | A value does not fit its option; `path` names it |
| `unknown_command` | 404 | No such command here |
| `command_not_allowed` | 403 | The space does not let you use it here |
| `command_changed` | 409 | It was redeclared since you read it: refetch |
| `bot_offline` | 409 | The bot is not connected, and has no [HTTP endpoint](/docs/http-endpoint/) |
| `room_encrypted` | 409 | A command on a message in an encrypted room, or a message there that answers nothing |
| `bots_cannot_use_commands` | 403 | |
| `invalid_component` | 400 | A button, menu or form breaks a rule; `path` says where |
| `unknown_component` | 404 | What was pressed is no longer on the message, or is switched off |
| `form_expired` | 410 | The form was open for over an hour |
| `unknown_interaction` | 404 | Not the bot's, or older than 15 minutes |
| `already_answered` / `not_answered` | 409 | A second callback / a follow-up or edit before the first answer |
| `invalid_answer` | 400 | Such as choices for a command, or a form for a form |
| `ephemeral_attachments` | 400 | An answer only one person sees cannot have attachments |
| `instance_unreachable` / `instance_too_old` | 502 | The instance the bot runs on |

## Across instances

A bot from another instance can be used like any other; clients show where it runs. The person's instance passes the command, the press or the form to the bot's instance, which gives it to the bot, so the bot does nothing special and answers its own instance. What the person fills in is then seen by the bot's instance. Ids in an interaction are always the ones of the bot's own instance, and the `id` in a message's `interaction` is the one the bot got. Every instance involved has to support commands; one that is too old for buttons and menus shows the message without them.
