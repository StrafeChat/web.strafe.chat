// A raw LiveKit participant, joined with a token minted from the SFU's own API key - the
// position of the SFU operator, or of anyone who obtains its credentials. Three modes:
//
//   raw    no frame encryption at all. instrument.js inspects every frame as it arrives
//          (the E2EE trailer, key indices) and passes it to the decoder untouched, so what
//          the decoder makes of it is exactly what an eavesdropper gets.
//   keys   LiveKit's own frame cryptor, holding only the keys the test gives it (a departed
//          participant's), to show those keys stop opening the call once it rotates.
//   plain  publishes its microphone in the clear, to show Strafe clients refuse to play it.
window.__probe = {
  room: null,
  encryptionErrors: 0,
  async start({ url, token, mode, keys = [], publish = false }) {
    const LK = window.LivekitClient;
    const opts = { adaptiveStream: false, dynacast: false };
    let provider = null;
    if (mode === 'keys') {
      class ProbeKeyProvider extends LK.BaseKeyProvider {
        constructor() {
          // The same parameters the web client's CallKeyProvider uses.
          super({ sharedKey: false, keyringSize: 16 });
        }
        async set(raw, identity, index) {
          const material = await LK.createKeyMaterialFromBuffer(new Uint8Array(raw).buffer);
          this.onSetEncryptionKey(material, identity, index);
        }
      }
      provider = new ProbeKeyProvider();
      opts.e2ee = { keyProvider: provider, worker: new Worker('/__probe/livekit-client.e2ee.worker.mjs', { type: 'module' }) };
    }
    const room = (this.room = new LK.Room(opts));
    room.on(LK.RoomEvent.TrackSubscribed, (track, pub, participant) => {
      window.__calls.labels[track.mediaStreamTrack.id] = `${participant.identity}|${pub.source}`;
    });
    room.on(LK.RoomEvent.EncryptionError, () => {
      this.encryptionErrors++;
    });
    await room.connect(url, token, { autoSubscribe: true });
    try {
      const sif = room.engine && room.engine.latestJoinResponse && room.engine.latestJoinResponse.sifTrailer;
      if (sif && sif.length) window.__calls.sifTrailer = Array.from(sif);
    } catch {
      /* older client */
    }
    if (provider) {
      this.provider = provider;
      await room.setE2EEEnabled(true);
      await this.setKeys(keys);
    }
    if (publish) await room.localParticipant.setMicrophoneEnabled(true);
    return { identity: room.localParticipant.identity, remotes: [...room.remoteParticipants.keys()] };
  },
  // keys mode: hand the frame cryptor more keys after joining (a departed participant's,
  // taken once the probe's own join had stopped changing them).
  async setKeys(keys) {
    for (const k of keys) await this.provider.set(k.raw, k.identity, k.keyIndex);
  },
  remotes() {
    return this.room ? [...this.room.remoteParticipants.keys()] : [];
  },
  async stop() {
    if (this.room) await this.room.disconnect();
    this.room = null;
  },
};
