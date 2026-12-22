// End-to-end encrypted calls, measured from the outside.
//
// Real Chromium instances run the production build of the web client against a real stack
// (equinox API + stargate, Scylla, Redis, LiveKit with its webhook). Every participant's
// fake camera and microphone send a signal that identifies them (lib/media.mjs), and the
// test decides what each browser could *decode* by analysing the remote tracks its peer
// connections deliver (browser/instrument.js) - not by asking the app what it thinks.
//
// What is asserted:
//  1. A browser without encoded-frame transforms is refused the join: it shows the reason,
//     creates no peer connection, and neither the API nor LiveKit ever has it in the room.
//  2. Two clients in a space voice room decrypt each other: each hears the other's tone and
//     sees the other's picture, and LiveKit reports every track they publish as GCM.
//  3. A participant holding a valid LiveKit token but no keys gets only ciphertext: every
//     frame it receives from them ends in the E2EE trailer, and its decoder, fed exactly
//     what the SFU forwarded, yields neither tone nor picture.
//  4. A participant publishing in the clear (server-minted token) is not played: the probe
//     can decode it, the Strafe clients drop the subscription.
//  5. Key rotation on membership change: a third client joins (everyone rotates), its keys
//     are captured, a probe holding exactly those keys decrypts the call (control), the third
//     client leaves, everyone rotates again - the two left still decrypt each other, and the
//     departed client's keys no longer open anything.
import { test, expect, chromium } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeAllMedia, SIGNALS } from './lib/media.mjs';
import { startWebServer } from './lib/server.mjs';
import {
  api,
  API_URL,
  LIVEKIT_WS,
  makeUser,
  makeSpaceWithVoiceRoom,
  voiceStates,
  rogueToken,
  livekitRoomName,
  listParticipants,
} from './lib/api.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const INSTRUMENT = join(here, 'browser', 'instrument.js');
const WEB_PORT = Number(process.env.CALLS_WEB_PORT ?? 3100);
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const STARGATE_URL = process.env.STRAFE_STARGATE_URL ?? 'ws://127.0.0.1:4001/events';

test.describe.configure({ mode: 'serial' });

/** Everything measured, written out at the end as the run's evidence. */
const evidence = { steps: {} };
const state = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- helpers --------------------------------------------------------------------------------

function chromeArgs(who) {
  const m = state.media[who];
  return [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${m.wav}`,
    `--use-file-for-fake-video-capture=${m.y4m}`,
    '--autoplay-policy=no-user-gesture-required',
  ];
}

async function launch(who) {
  const browser = await chromium.launch({ channel: 'chromium', args: chromeArgs(who) });
  state.browsers.push(browser);
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width: 1280, height: 800 },
    permissions: ['microphone', 'camera'],
  });
  const page = await context.newPage();
  const log = [];
  state.logs[`${who}-${Object.keys(state.logs).length}`] = log;
  page.on('console', (m) => log.push(`[${new Date().toISOString()}] ${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => log.push(`[${new Date().toISOString()}] pageerror: ${e.message}`));
  return { browser, context, page };
}

/** A web client signed in as `user`, opened on the space's voice room. */
async function openClient(who, user, cfg = {}) {
  const { context, page } = await launch(who);
  await context.addInitScript(
    ({ token, cfg }) => {
      window.__CALLS_CFG = Object.assign({ tones: [440, 700, 1000, 1200, 1500] }, cfg);
      try {
        localStorage.setItem('session_token', token);
      } catch {
        /* storage unavailable */
      }
    },
    { token: user.token, cfg }
  );
  await context.addInitScript({ path: INSTRUMENT });
  await page.goto(`${WEB}/spaces/${state.space.spaceId}/rooms/${state.space.roomId}`);
  return page;
}

/** Close whatever modal the app opened on first run (the key-backup welcome). */
async function dismissDialogs(page) {
  for (let i = 0; i < 6; i++) {
    const open = await page.locator('[role="dialog"][aria-modal="true"]').count();
    if (!open) return;
    await page.keyboard.press('Escape');
    await sleep(500);
  }
}

/** Click through first-run dialogs that may cover the target. */
async function clickWhenReady(page, locator, timeout = 60_000) {
  const deadline = Date.now() + timeout;
  await locator.waitFor({ state: 'visible', timeout });
  await sleep(1500); // let first-run dialogs appear before the click, not on top of it
  for (;;) {
    await dismissDialogs(page);
    try {
      await locator.click({ timeout: 3000 });
      return;
    } catch (err) {
      if (Date.now() > deadline) throw err;
    }
  }
}

async function joinCall(page, { video = true } = {}) {
  await clickWhenReady(page, page.getByRole('button', { name: video ? 'Join with video' : 'Join voice', exact: true }));
  // The dock says so only once the call is up; the room header's lock is what the person sees.
  await expect(page.getByText('Voice connected', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('End-to-end encrypted', { exact: true }).first()).toBeVisible();
  await dismissDialogs(page);
}

const measure = (page, ms = 4000) => page.evaluate((ms) => window.__calls.measure(ms), ms);

/** Highest fraction of samples in which `hz` was heard, across a page's audio tracks. */
function toneScore(results, hz, filter = () => true) {
  return Math.max(0, ...results.filter((r) => r.kind === 'audio' && filter(r)).map((r) => r.tones[hz] ?? 0));
}
/** Best share of fresh frames showing `pattern`, across video tracks with enough frames. */
function patternScore(results, pattern, filter = () => true) {
  return Math.max(
    0,
    ...results
      .filter((r) => r.kind === 'video' && filter(r) && r.fresh >= 5)
      .map((r) => (r.patterns[pattern] ?? 0) / r.fresh)
  );
}
/** Total fresh frames showing `pattern`, any track. */
function patternFrames(results, pattern, filter = () => true) {
  return results.filter((r) => r.kind === 'video' && filter(r)).reduce((n, r) => n + (r.patterns[pattern] ?? 0), 0);
}
function hears(results, who, filter) {
  return toneScore(results, SIGNALS[who].tone, filter) >= 0.5;
}
function sees(results, who, filter) {
  return patternScore(results, SIGNALS[who].pattern, filter) >= 0.5;
}

/** Measure until `ok(results)` holds; keep the last results for the failure message. */
async function measureUntil(page, label, ok, { timeout = 60_000, ms = 3000 } = {}) {
  const deadline = Date.now() + timeout;
  let last = [];
  for (;;) {
    last = await measure(page, ms);
    if (ok(last)) {
      evidence.steps[label] = last;
      return last;
    }
    if (Date.now() > deadline) {
      evidence.steps[label + ' (FAILED)'] = last;
      throw new Error(`${label}: condition not met within ${timeout} ms; last measurement:\n${JSON.stringify(last, null, 1)}`);
    }
  }
}

function whoIs(identity) {
  for (const [who, u] of Object.entries(state.users)) if (identity?.startsWith(`${u.id}.`)) return who;
  return null;
}
const labelOf = (who) => (r) => r.label && whoIs(r.label.split('|')[0]) === who;

// A probe is a space member who joined the call through the API - so the API keeps it in the
// room - but never opened the client: it has no device, so no client sends it a key. With
// opts.rogue it is instead a stranger holding a token minted with LiveKit's secret, which the
// API ejects (see the test for that).
async function openProbe(who, mode, opts = {}) {
  const { page } = await launch(who);
  await page.goto(`${WEB}/__probe/?mode=${mode}`);
  let identity, token;
  if (opts.rogue) {
    identity = `calls-e2e-${mode}-probe-${Date.now()}`;
    token = rogueToken(identity, livekitRoomName(state.space.roomId), { canPublish: !!opts.publish });
  } else {
    const joined = await api('POST', `/rooms/${state.space.roomId}/voice/join`, { token: opts.member.token, body: {} });
    if (!joined?.token) throw new Error(`voice join for ${opts.member.username} returned no token: ${JSON.stringify(joined).slice(0, 300)}`);
    token = joined.token;
    identity = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub;
  }
  const info = await page.evaluate((o) => window.__probe.start(o), {
    url: LIVEKIT_WS,
    token,
    mode,
    keys: opts.keys ?? [],
    publish: !!opts.publish,
  });
  return { page, identity, info };
}

/** probe0's view of each Strafe participant's frames, by who sent them. */
async function frameReport(page) {
  const raw = await page.evaluate(() => window.__calls.frameReport());
  const out = {};
  for (const st of Object.values(raw)) {
    if (!st.label) continue;
    const [identity, source] = st.label.split('|');
    const who = whoIs(identity) ?? identity;
    (out[who] ??= {})[source] = st;
  }
  return out;
}

async function currentKeyIndex(probePage, who) {
  const rep = await frameReport(probePage);
  const tracks = Object.values(rep[who] ?? {});
  const idx = [...new Set(tracks.map((t) => t.keyIndex))];
  return idx.length === 1 ? idx[0] : null; // null while audio and video disagree mid-switch
}

async function waitForKeyIndex(probePage, who, ok, timeout = 45_000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const idx = await currentKeyIndex(probePage, who);
    if (idx !== null && idx >= 0 && ok(idx)) return idx;
    if (Date.now() > deadline) throw new Error(`key index of ${who} never satisfied the condition (last ${idx}): ${JSON.stringify(await frameReport(probePage))}`);
    await sleep(500);
  }
}

// ---- setup ----------------------------------------------------------------------------------

test.beforeAll(async () => {
  test.setTimeout(300_000); // registering seven accounts waits out the rate limit
  state.browsers = [];
  state.logs = {};
  state.media = writeAllMedia(mkdtempSync(join(tmpdir(), 'calls-e2e-')));
  state.server = await startWebServer({ port: WEB_PORT, config: { apiUrl: API_URL, stargateUrl: STARGATE_URL } });
  const [A, B, C, D] = [await makeUser('alice'), await makeUser('bob'), await makeUser('carol'), await makeUser('dave')];
  // Members who only ever join as probes (openProbe): no client, so no device and no keys.
  const [P0, P1, P2] = [await makeUser('probezero'), await makeUser('probeplain'), await makeUser('probekeys')];
  state.users = { A, B, C, D, P0, P1, P2 };
  state.space = await makeSpaceWithVoiceRoom(A, [B, C, D, P0, P1, P2]);
  state.lkRoom = livekitRoomName(state.space.roomId);
  evidence.users = Object.fromEntries(Object.entries(state.users).map(([k, u]) => [k, u.id]));
  evidence.space = state.space;
});

test.afterAll(async ({}, testInfo) => {
  for (const [who, log] of Object.entries(state.logs ?? {})) {
    writeFileSync(testInfo.outputPath(`console-${who}.log`), log.join('\n'));
  }
  writeFileSync(testInfo.outputPath('evidence.json'), JSON.stringify(evidence, null, 1));
  for (const b of state.browsers ?? []) await b.close().catch(() => undefined);
  state.server?.close();
});

test.afterEach(async ({}, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  for (const b of state.browsers ?? []) {
    for (const ctx of b.contexts()) {
      for (const [i, p] of ctx.pages().entries()) {
        await p
          .screenshot({ path: testInfo.outputPath(`failure-${state.browsers.indexOf(b)}-${i}.png`) })
          .catch(() => undefined);
      }
    }
  }
});

// ---- tests ----------------------------------------------------------------------------------

test('a browser that cannot encrypt is refused the call', async () => {
  const page = await openClient('D', state.users.D, { noE2EE: true });
  expect(
    await page.evaluate(
      () => typeof window.RTCRtpScriptTransform === 'undefined' && typeof RTCRtpSender.prototype.createEncodedStreams === 'undefined'
    )
  ).toBe(true);
  await clickWhenReady(page, page.getByRole('button', { name: 'Join voice', exact: true }));
  await expect(page.getByText('This browser cannot encrypt calls', { exact: false })).toBeVisible({ timeout: 15_000 });
  await sleep(3000);
  const pcs = await page.evaluate(() => window.__calls.pcs.length);
  const states = await voiceStates(state.users.D, state.space.roomId);
  const lk = await listParticipants(state.lkRoom);
  evidence.steps.refused = { peerConnections: pcs, voiceStates: states, livekit: lk.map((p) => p.identity) };
  expect(pcs, 'no peer connection may be created').toBe(0);
  expect(states.filter((s) => String(s.user_id) === state.users.D.id)).toHaveLength(0);
  expect(lk.filter((p) => p.identity.startsWith(`${state.users.D.id}.`))).toHaveLength(0);
  await page.context().browser().close();
  state.browsers = state.browsers.filter((b) => b !== page.context().browser());
});

test('two clients decrypt each other', async () => {
  state.pageA = await openClient('A', state.users.A);
  await joinCall(state.pageA);
  state.pageB = await openClient('B', state.users.B);
  await joinCall(state.pageB);

  await measureUntil(state.pageA, 'A receives B', (r) => hears(r, 'B') && sees(r, 'B'));
  await measureUntil(state.pageB, 'B receives A', (r) => hears(r, 'A') && sees(r, 'A'));

  // The SFU's own view: every track either of them publishes is announced as encrypted.
  const lk = await listParticipants(state.lkRoom);
  evidence.steps['livekit tracks'] = lk.map((p) => ({ identity: p.identity, tracks: (p.tracks ?? []).map((t) => [t.source, t.encryption]) }));
  for (const who of ['A', 'B']) {
    const p = lk.find((x) => whoIs(x.identity) === who);
    expect(p, `${who} is in the LiveKit room`).toBeTruthy();
    state.users[who].identity = p.identity;
    const sources = (p.tracks ?? []).map((t) => t.source);
    expect(sources).toEqual(expect.arrayContaining(['MICROPHONE', 'CAMERA']));
    for (const t of p.tracks) expect(t.encryption, `${who} ${t.source} encryption`).toBe('GCM');
  }
});

test('a participant without keys receives only ciphertext', async () => {
  const probe = await openProbe('P', 'raw', { member: state.users.P0 });
  state.probe0 = probe.page;
  expect(probe.info.remotes.map(whoIs)).toEqual(expect.arrayContaining(['A', 'B']));
  await sleep(4000);
  const decoded = await measure(state.probe0, 8000);
  const frames = await frameReport(state.probe0);
  evidence.steps['probe0 decoded'] = decoded;
  evidence.steps['probe0 frames'] = frames;

  for (const who of ['A', 'B']) {
    for (const source of ['microphone', 'camera']) {
      const st = frames[who]?.[source];
      expect(st, `probe receives ${who}'s ${source}`).toBeTruthy();
      expect(st.total - st.empty, `${who} ${source} frames`).toBeGreaterThan(30);
      // Every frame that is not empty or server-injected carries the E2EE trailer.
      expect(st.other, `${who} ${source} frames without the E2EE trailer: ${JSON.stringify(st.otherSamples)}`).toBe(0);
      expect(st.trailer).toBeGreaterThan(30);
    }
    // And what the decoder made of those frames is nothing like the sender's media.
    expect(toneScore(decoded, SIGNALS[who].tone), `probe must not hear ${who}`).toBe(0);
    expect(patternFrames(decoded, SIGNALS[who].pattern), `probe must not see ${who}`).toBe(0);
  }
  // It did receive media for both of them, so "nothing decoded" is not "nothing arrived".
  const received = decoded.filter((r) => r.stats && r.stats.bytesReceived > 0).map((r) => whoIs(r.label?.split('|')[0]));
  expect(received).toEqual(expect.arrayContaining(['A', 'B']));
});

test('a LiveKit participant the API did not admit is removed', async () => {
  // Holding LiveKit's secret is not enough to sit in a call: the API removes a participant
  // no voice state accounts for (equinox voice webhook and reconciler).
  const rogue = await openProbe('P', 'raw', { rogue: true });
  const deadline = Date.now() + 45_000;
  let present = true;
  while (Date.now() < deadline) {
    const lk = await listParticipants(state.lkRoom);
    present = lk.some((p) => p.identity === rogue.identity);
    if (!present) break;
    await sleep(1000);
  }
  evidence.steps['rogue participant removed'] = { identity: rogue.identity, removed: !present };
  expect(present, 'the stranger is still in the LiveKit room').toBe(false);
  await rogue.page.close();
});

test('a participant publishing in the clear is not played', async () => {
  const plain = await openProbe('P', 'plain', { publish: true, member: state.users.P1 });
  state.probeP = plain.page;
  await sleep(5000);
  const [atA, atB, atProbe] = await Promise.all([measure(state.pageA, 5000), measure(state.pageB, 5000), measure(state.probe0, 5000)]);
  evidence.steps['plaintext publisher'] = { atA, atB, atProbe, frames: await frameReport(state.probe0) };
  // Control: it really is decodable plaintext - the raw probe hears it.
  expect(toneScore(atProbe, SIGNALS.P.tone), 'control: the raw probe hears the plaintext publisher').toBeGreaterThanOrEqual(0.5);
  expect(toneScore(atA, SIGNALS.P.tone), 'A must not receive the plaintext track').toBe(0);
  expect(toneScore(atB, SIGNALS.P.tone), 'B must not receive the plaintext track').toBe(0);
  // ...while the call itself carries on.
  expect(hears(atA, 'B') && hears(atB, 'A')).toBe(true);
  await state.probeP.evaluate(() => window.__probe.stop());
});

test('keys rotate on membership change; a departed client cannot decrypt', async () => {
  // The probe that will hold C's keys joins first: as a member its join is a membership
  // change too, and keys taken from C before it would already be stale.
  const probeC = await openProbe('P', 'keys', { member: state.users.P2 });
  state.probeC = probeC.page;
  const idxBefore = {};
  for (const who of ['A', 'B']) {
    const start = await currentKeyIndex(state.probe0, who);
    // Wait for the rotation its join causes, if it causes one, then take where keys stand.
    idxBefore[who] = await waitForKeyIndex(state.probe0, who, (i) => i !== start, 15_000).catch(() => currentKeyIndex(state.probe0, who));
  }

  state.pageC = await openClient('C', state.users.C);
  await joinCall(state.pageC);
  await measureUntil(state.pageC, 'C receives A and B', (r) => hears(r, 'A') && hears(r, 'B') && sees(r, 'A') && sees(r, 'B'));
  await measureUntil(state.pageA, 'A receives C', (r) => hears(r, 'C') && sees(r, 'C') && hears(r, 'B'));
  await measureUntil(state.pageB, 'B receives C', (r) => hears(r, 'C') && sees(r, 'C') && hears(r, 'A'));

  // Joining rotated everyone's key: C was never given what protected the call before it.
  const idxDuring = {};
  for (const who of ['A', 'B']) idxDuring[who] = await waitForKeyIndex(state.probe0, who, (i) => i !== idxBefore[who]);

  // What C holds for A and B, raw - a departed client that kept its keys.
  const keyLog = await state.pageC.evaluate(() => window.__calls.keyLog);
  const held = keyLog.filter((k) => !k.isPublisher && k.raw && ['A', 'B'].includes(whoIs(k.identity)));
  evidence.steps.rotation = { idxBefore, idxDuring, heldByC: held.map((k) => ({ who: whoIs(k.identity), keyIndex: k.keyIndex })) };
  for (const who of ['A', 'B']) {
    expect(held.some((k) => whoIs(k.identity) === who && k.keyIndex === idxDuring[who]), `C holds ${who}'s current key`).toBe(true);
  }

  // Control: with exactly C's keys, a probe decrypts the call while C is in it.
  await state.probeC.evaluate((keys) => window.__probe.setKeys(keys), held.map(({ identity, keyIndex, raw }) => ({ identity, keyIndex, raw })));
  await measureUntil(state.probeC, 'probe with C keys decrypts (control)', (r) => hears(r, 'A') && hears(r, 'B') && sees(r, 'A') && sees(r, 'B'));

  // C leaves; the two who stay rotate away from every key C had.
  // The voice dock and the call stage each have one; either leaves the call.
  await state.pageC.getByRole('button', { name: 'Disconnect', exact: true }).first().click();
  const idxAfter = {};
  for (const who of ['A', 'B']) {
    idxAfter[who] = await waitForKeyIndex(state.probe0, who, (i) => i !== idxDuring[who]);
    expect(held.some((k) => whoIs(k.identity) === who && k.keyIndex === idxAfter[who]), `C never received ${who}'s new key`).toBe(false);
  }
  evidence.steps.rotation.idxAfter = idxAfter;
  // Frames already in the jitter buffer at the switch play out, and the audio decoder
  // conceals for a moment after them; neither is new media. Wait that out.
  await sleep(3000);
  // Chromium only pulls a remote audio track while something plays it, so the probe's jitter
  // buffer still holds its last half second from before the switch - decrypted while C was
  // in the call - and the next measurement would play that out first (run 49696638072: ~26
  // frames each of A and B, while every frame on the wire had switched to the new key 3 s
  // earlier and never switched back). Play it out, and keep what came out as evidence; the
  // measurement below is the one that must decode nothing.
  // Concealment starts only once the buffer is empty, so its fade-out can fall in the next
  // measurement (run 51136327202: nothing emitted, every sample concealed, one reading of A's
  // tone at -72 dB). So drain until a measurement had nothing to emit; the one below still has
  // to be silent throughout, and it fails if keys C held ever open a frame again.
  for (let i = 0; i < 5; i++) {
    const drained = await measure(state.probeC, 3000);
    evidence.steps['after C left: jitter buffer drained'] = drained;
    const audio = drained.filter((r) => r.kind === 'audio' && r.stats);
    if (audio.length > 0 && audio.every((r) => r.stats.jitterBufferEmittedCount === 0)) break;
  }

  const [atProbeC, atA, atB, frames] = await Promise.all([
    measure(state.probeC, 8000),
    measure(state.pageA, 8000),
    measure(state.pageB, 8000),
    frameReport(state.probe0),
  ]);
  evidence.steps['after C left'] = { atProbeC, atA, atB, frames, probeCErrors: await state.probeC.evaluate(() => window.__probe.encryptionErrors) };
  for (const who of ['A', 'B']) {
    const mine = atProbeC.filter(labelOf(who));
    expect(mine.map((r) => r.kind), `the probe still receives ${who}'s audio and video`).toEqual(expect.arrayContaining(['audio', 'video']));
    // Not one frame got through decryption: no audio reached the jitter buffer, no video
    // frame reached the decoder - and nothing that sounds or looks like them came out.
    for (const r of mine.filter((r) => r.kind === 'audio')) {
      expect(r.stats?.jitterBufferEmittedCount, `${who}'s audio frames decrypted with C's keys`).toBe(0);
    }
    for (const r of mine.filter((r) => r.kind === 'video')) {
      expect(r.stats?.framesDecoded, `${who}'s video frames decrypted with C's keys`).toBe(0);
    }
    expect(toneScore(mine, SIGNALS[who].tone), `C's keys must not open ${who}'s audio after the rotation`).toBe(0);
    expect(patternFrames(mine, SIGNALS[who].pattern), `C's keys must not open ${who}'s video after the rotation`).toBe(0);
    for (const source of ['microphone', 'camera']) expect(frames[who]?.[source]?.other ?? 0).toBe(0);
  }
  // The media was still flowing to the probe - it just no longer decrypts.
  const flowing = atProbeC.filter((r) => r.stats && r.stats.packetsReceived > 0).map((r) => whoIs(r.label?.split('|')[0]));
  expect(flowing).toEqual(expect.arrayContaining(['A', 'B']));
  expect(hears(atA, 'B') && sees(atA, 'B'), 'A still decrypts B').toBe(true);
  expect(hears(atB, 'A') && sees(atB, 'A'), 'B still decrypts A').toBe(true);
});

