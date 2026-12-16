// REST helpers for the stack under test: the Strafe API (accounts, a space, its voice room)
// and LiveKit's own server API, which the test uses the way an operator - or anyone holding
// the SFU's credentials - could: to mint a token for a participant Strafe never admitted.
import { createHmac, randomBytes } from 'node:crypto';

export const API_URL = process.env.STRAFE_API_URL ?? 'http://127.0.0.1:4000';
export const LIVEKIT_HTTP = process.env.LIVEKIT_HTTP_URL ?? 'http://127.0.0.1:7880';
export const LIVEKIT_WS = process.env.LIVEKIT_WS_URL ?? 'ws://127.0.0.1:7880';
const LK_KEY = process.env.LIVEKIT_API_KEY ?? '';
const LK_SECRET = process.env.LIVEKIT_API_SECRET ?? '';

// The API's rate limits stay on in the test: a 429 (registration allows a few accounts a
// minute per address, and this test makes seven) is waited out as a client would, for up to
// two minutes per request.
export async function api(method, path, { token, body } = {}) {
  const deadline = Date.now() + 120_000;
  let res;
  for (;;) {
    res = await fetch(API_URL + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (res.status !== 429 || Date.now() > deadline) break;
    const wait = Math.min(30, Math.max(1, Number(res.headers.get('retry-after')) || 6));
    await res.text();
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
  return json;
}

const runTag = randomBytes(3).toString('hex');

/** Register and sign in a fresh account. */
export async function makeUser(name) {
  const username = `${name}${runTag}`.toLowerCase();
  const email = `${username}@example.com`;
  const password = `Calls-e2e-${randomBytes(12).toString('hex')}!`;
  const reg = await api('POST', '/auth/register', {
    body: { email, username, password, date_of_birth: '1990-01-01T00:00:00Z' },
  });
  const login = await api('POST', '/auth/login', { body: { email, password } });
  if (!login?.token) throw new Error(`login for ${username} returned no token: ${JSON.stringify(login)}`);
  return { name, id: String(reg.id), username, email, password, token: login.token };
}

/** owner creates a space, everyone else joins it by invite; returns the space and its voice room. */
export async function makeSpaceWithVoiceRoom(owner, members) {
  const space = await api('POST', '/spaces', { token: owner.token, body: { name: `Calls ${runTag}` } });
  const spaceId = String(space.id);
  const roomsRes = await api('GET', `/spaces/${spaceId}/rooms`, { token: owner.token });
  const rooms = Array.isArray(roomsRes) ? roomsRes : roomsRes?.rooms ?? [];
  const voiceRoom = rooms.find((r) => Number(r.type) === 4);
  if (!voiceRoom) throw new Error(`no voice room in new space: ${JSON.stringify(rooms).slice(0, 400)}`);
  const invite = await api('POST', `/spaces/${spaceId}/invites`, { token: owner.token, body: { max_uses: 10 } });
  for (const m of members) await api('POST', `/spaces/invites/${invite.code}/join`, { token: m.token });
  return { spaceId, roomId: String(voiceRoom.id) };
}

export async function voiceStates(user, roomId) {
  const res = await api('GET', `/rooms/${roomId}/voice/states`, { token: user.token });
  return res?.states ?? [];
}

// ---- LiveKit ---------------------------------------------------------------------------

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** A LiveKit access token (HS256 JWT), signed with the server's API secret. */
export function livekitToken(identity, videoGrant, ttlSeconds = 3600) {
  if (!LK_KEY || !LK_SECRET) throw new Error('LIVEKIT_API_KEY / LIVEKIT_API_SECRET are not set');
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(
    JSON.stringify({ iss: LK_KEY, sub: identity, name: identity, nbf: now - 10, exp: now + ttlSeconds, video: videoGrant })
  );
  const sig = b64url(createHmac('sha256', LK_SECRET).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${sig}`;
}

export const livekitRoomName = (roomId) => `strafe_${roomId}`;

/** A join token for a participant Strafe knows nothing about. */
export function rogueToken(identity, roomName, { canPublish = false } = {}) {
  return livekitToken(identity, { room: roomName, roomJoin: true, canSubscribe: true, canPublish, canPublishData: false });
}

/** RoomService.ListParticipants - who LiveKit has in the room, with their tracks. */
export async function listParticipants(roomName) {
  const token = livekitToken('calls-e2e-admin', { room: roomName, roomAdmin: true, roomList: true }, 120);
  const res = await fetch(`${LIVEKIT_HTTP}/twirp/livekit.RoomService/ListParticipants`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ room: roomName }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`ListParticipants -> ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text).participants ?? [];
}
