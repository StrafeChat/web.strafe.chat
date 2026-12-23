---
title: Commands
description: Slash commands and menu commands for bots - declaring them with typed options, receiving interactions, answering for everyone or for one person, autocomplete, who may use what, and commands across instances.
slug: commands
---

# Commands

A **command** is something a bot declares. People find it by typing `/`, or in the menu of a person or a message; the client asks for what the command needs, and the bot gets typed values. The bot does not have to read any messages.

Objects and numbers follow Discord's where both have the thing, so command builders of Discord libraries mostly work as they are. Buttons, select menus and modals do not exist yet.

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

- `type` is `2` for a command and `4` for [autocomplete](#autocomplete).
- `space_id`, `member` and `app_permissions` are absent in a PM. `permissions` and `app_permissions` are decimal strings, for this room.
- `data.resolved` holds what the ids stand for: `users`, `members`, `roles`, `rooms` (id, name, type), and for a message command `messages`.
- `data.target_id` is the person or message a menu command was used on. The bot gets that one message, whether or not it could read it by itself.

The instance has checked the values against the command's options and that the person may use the command there.

## Answering

`POST /interactions/:id/callback` with the bot's token. Do it within a few seconds: after about six, the person is told that the bot didn't answer. An interaction can be answered for 15 minutes.

```json
{ "type": 4, "data": { "plaintext": "You rolled 5." } }
```

| `type` | |
| --- | --- |
| `4` | A message. `data` takes `plaintext`, [`embeds`](/docs/embeds/), `attachments` (uploaded ids) and `ephemeral`. The answer is the message |
| `5` | "Working on it…": the message follows. `data.ephemeral` decides now who will see it. `204` |
| `8` | Suggestions, for autocomplete. `204` |

| Route | |
| --- | --- |
| `PATCH /interactions/:id/messages/@original` | Change the first answer, or give the one a type `5` promised |
| `DELETE /interactions/:id/messages/@original` | Take it back |
| `POST /interactions/:id/messages` | Another message. After a type `5`, the first one is the answer that was promised |

The answer is an ordinary message of the bot, so it needs the permissions any message does. It carries `interaction` (`{"id", "type", "name", "user_id", "user"}`), and clients show "Alice used /roll" above it. The instance sets that field; a bot cannot claim it for another message.

### Only for the person who asked

With `ephemeral: true` only that person sees the answer. It is stored nowhere: it is gone when they reload, and it cannot have attachments. A `PATCH` replaces it as a whole.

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

Commands do not work in end-to-end encrypted rooms, where the bot could neither read nor answer, and bots cannot use commands.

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
| `bot_offline` | 409 | The bot is not connected |
| `room_encrypted` | 409 | Commands do not work in encrypted rooms |
| `bots_cannot_use_commands` | 403 | |
| `unknown_interaction` | 404 | Not the bot's, or older than 15 minutes |
| `already_answered` / `not_answered` | 409 | A second callback / a follow-up or edit before the first answer |
| `invalid_answer` | 400 | Such as choices for a command |
| `ephemeral_attachments` | 400 | An answer only one person sees cannot have attachments |
| `instance_unreachable` / `instance_too_old` | 502 | The instance the bot runs on |

## Across instances

A bot from another instance can be used like any other; clients show where it runs. The person's instance passes the command to the bot's instance, which gives it to the bot, so the bot does nothing special and answers its own instance. What the person fills in is then seen by the bot's instance. Ids in an interaction are always the ones of the bot's own instance, and the `id` in a message's `interaction` is the one the bot got. Every instance involved has to support commands.
