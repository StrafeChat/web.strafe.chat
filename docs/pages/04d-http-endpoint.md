---
title: HTTP endpoint
description: Bots without a gateway connection - getting commands, buttons, forms and a few events as signed HTTP requests, checking the Ed25519 signature, answering in the response, retries, and the log of recent requests.
slug: http-endpoint
---

# HTTP endpoint

A bot normally holds a [gateway](/docs/gateway/) connection. One that only answers [commands](/docs/commands/) does not need to: give it an **HTTP endpoint**, and the instance sends it every command as a signed request. It can run on a serverless platform, or sleep until someone uses it.

With an endpoint set, commands, buttons, menus, forms and autocomplete go there and **not** to the gateway, even if the bot is connected as well. The bot need not be online for people to use it.

[strafe.js](https://github.com/StrafeChat/strafe.js) does all of what follows with `createEndpoint()`.

## Setting it up

1. Open **Settings → Developers**, your application, **HTTP endpoint**, and copy the **public key**. It belongs to this bot and stays the same.
2. Put your program behind an `https` address with a valid certificate. Addresses in private networks are refused, and redirects are not followed.
3. Enter the address and choose **Check and save**. The instance sends two test requests: a ping, which has to be answered with `{"type": 1}`, and the same ping with a wrong signature, which has to be answered with `401`. Only then is the address saved.

## Checking the signature

Every request is a `POST` with a JSON body and two headers:

| Header | |
| --- | --- |
| `X-Signature-Timestamp` | Unix time in seconds |
| `X-Signature-Ed25519` | Hex: the Ed25519 signature over the timestamp followed by the body, exactly as it came |

Anyone can send requests to your address, so check every one before reading it, and answer `401` when the signature is wrong. Refuse old timestamps too (five minutes is plenty), so that nobody can repeat a request they recorded. The headers are Discord's, so libraries for Discord interactions can check them.

```js
import { createServer } from 'node:http';

const key = await crypto.subtle.importKey('raw', Buffer.from(process.env.STRAFE_PUBLIC_KEY, 'hex'), 'Ed25519', false, ['verify']);

createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req.setEncoding('utf8')) body += chunk;

  const timestamp = req.headers['x-signature-timestamp'] ?? '';
  const signature = Buffer.from(req.headers['x-signature-ed25519'] ?? '', 'hex');
  const recent = Math.abs(Date.now() / 1000 - Number(timestamp)) < 300;
  if (!recent || !(await crypto.subtle.verify('Ed25519', key, signature, Buffer.from(timestamp + body)))) {
    res.writeHead(401).end();
    return;
  }

  const request = JSON.parse(body);
  let answer = { type: 1 }; // the test request
  if (request.type === 2) answer = { type: 4, data: { plaintext: `You used /${request.data.name}.` } };
  res.setHeader('content-type', 'application/json').end(JSON.stringify(answer));
}).listen(3000);
```

## Interactions

The body is the interaction, the same object as [`INTERACTION_CREATE`](/docs/commands/#receiving-an-interaction) on the gateway: `type` is `2` for a command, `3` for a button or menu, `4` for autocomplete and `5` for a form.

You have **three seconds**, and two ways to answer:

- **In the response**: `200` with the object you would send to the [callback](/docs/commands/#answering), such as `{"type": 4, "data": {"plaintext": "Hello"}}`. Every type works.
- **With a request of your own**: respond with an empty body (`204`), and call `POST /interactions/:id/callback` with the bot's token. You can do that before you respond, too.

If the work takes longer, answer with type `5` and change the answer within 15 minutes. Follow-ups, edits and everything else are the usual [routes](/docs/commands/#answering).

An interaction is sent once. If the address cannot be reached, takes too long, or answers with something that is not an answer, the person is told at once that the bot didn't answer.

## Events

Pick the events to send along with the address:

| Event | |
| --- | --- |
| `SPACE_CREATE` | The bot was added to a space. The space, without its rooms and roles |
| `SPACE_LEAVE` | The bot was removed, or the space deleted |
| `SPACE_MEMBER_ADD`, `SPACE_MEMBER_REMOVE` | Someone joined or left a space the bot is in |
| `MESSAGE_CREATE` | A private message to the bot, or a message that mentions it. Never one in an encrypted room |

```json
{
  "type": 0,
  "id": "2135900000000000001",
  "application_id": "2100000000000000001",
  "attempt": 1,
  "event": {
    "type": "SPACE_LEAVE",
    "created_at": "2026-12-24T10:00:00Z",
    "space_id": "2130000000000000001",
    "data": { "space_id": "2130000000000000001" }
  }
}
```

`data` is what the gateway sends for that event; `room_id` is there when it is about a room. Everything else (all messages of a room, reactions, presence, voice) needs the gateway.

Answer with any `2xx` within ten seconds. Otherwise the event is sent again after 10 seconds, 1 minute, 5 minutes and 30 minutes, five times in all, with the same `id` and the next `attempt`. An event can arrive twice, or out of order, so remember the ids you have handled. A message that was deleted in the meantime is not sent again.

At most 500 events wait for one bot; past that, new ones are dropped. If every event fails for three days, no more are sent and you get a message about it. **Check and save** starts them again. Interactions are not affected by any of this.

## Recent requests

The last requests are listed under the address, with the status, the time taken and what went wrong. They are kept for three days, and name the command or event but never a person, space or room. Successful autocomplete is left out, and a busy bot's list is a sample.

| `error` | |
| --- | --- |
| `unreachable` | No connection |
| `bad_certificate` | The certificate is not valid for the address |
| `blocked_address` | The address leads into a private network |
| `timeout` | No complete answer in time |
| `redirect` | Answered with a redirect |
| `status` | Answered with a status that is not `2xx` |
| `bad_answer` | The answer is not one, or was refused; `detail` says why |
| `answer_too_large` | More than 1 MiB |
| `busy` | Too many interactions were already waiting for the bot |
| `ignores_signature` | Test only: the wrong signature was accepted |

## Settings over the API

For the application's owner, signed in:

| Route | |
| --- | --- |
| `GET /applications/:id/endpoint` | `{"url", "events", "public_key", "failing_since", "stopped", "available_events"}`. `url` is `""` when none is set |
| `PUT /applications/:id/endpoint` | `{"url", "events"}`: check and save. `400` `invalid_endpoint_url` or `invalid_endpoint_events`; `422` `endpoint_<error>` when the check failed, with an error of the table above |
| `DELETE /applications/:id/endpoint` | Back to the gateway |
| `GET /applications/:id/endpoint/deliveries` | The last 50, newest first: `{"id", "delivery_id", "kind", "name", "attempt", "status", "error", "detail", "ms", "at", "retry_at"}`. `kind` is `ping`, `command`, `press`, `form`, `autocomplete` or `event`; `error` is `""` when it arrived |

## Across instances

People on other instances use the bot like any other. Your program only ever hears from the instance the bot is registered on, with the same key.
