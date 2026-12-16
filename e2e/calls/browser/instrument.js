// Test instrumentation, injected before any of the page's own scripts (Playwright
// addInitScript for the web client, a plain <script> on the probe page). It only observes:
//
//  - every RTCPeerConnection and every remote track it delivers, so the test can measure
//    what a page actually decoded (tone frequency through WebAudio, picture layout through a
//    canvas, inbound-rtp counters) without any hook in the app;
//  - the raw bytes of every LiveKit media key the page installs (crypto.subtle.importKey of
//    HKDF material, matched to the key provider's setKey message by CryptoKey identity), so a
//    departed participant's keys can be handed to a probe to show they stop working;
//  - with __CALLS_CFG.rawFrames, the encoded frames as they arrive from the SFU, before any
//    decryption: their E2EE trailer (IV length 12, key index) and key-index changes. Frames
//    are passed on untouched, so the decoder sees exactly what the SFU forwarded.
//
// With __CALLS_CFG.noE2EE it removes the encoded-transform APIs first, simulating a browser
// that cannot encrypt call media.
(() => {
  if (window.__calls) return;
  const cfg = window.__CALLS_CFG || {};
  const calls = (window.__calls = {
    cfg,
    pcs: [],
    tracks: [],
    labels: {},
    frames: {},
    keyLog: [],
    sifTrailer: null,
    errors: [],
  });

  if (cfg.noE2EE) {
    try {
      delete window.RTCRtpScriptTransform;
      if (window.RTCRtpSender) delete window.RTCRtpSender.prototype.createEncodedStreams;
      if (window.RTCRtpReceiver) delete window.RTCRtpReceiver.prototype.createEncodedStreams;
    } catch (e) {
      calls.errors.push('noE2EE: ' + e);
    }
  }

  // ---- media key harvest ----------------------------------------------------------------
  const rawOf = new WeakMap();
  try {
    const subtle = window.crypto && window.crypto.subtle;
    if (subtle) {
      const importKey = subtle.importKey.bind(subtle);
      subtle.importKey = async function (format, keyData, algorithm, extractable, usages) {
        const key = await importKey(format, keyData, algorithm, extractable, usages);
        try {
          const name = typeof algorithm === 'string' ? algorithm : algorithm && algorithm.name;
          if (format === 'raw' && name === 'HKDF') {
            const bytes = ArrayBuffer.isView(keyData)
              ? new Uint8Array(keyData.buffer, keyData.byteOffset, keyData.byteLength)
              : new Uint8Array(keyData);
            rawOf.set(key, Array.from(bytes));
          }
        } catch {
          /* observation only */
        }
        return key;
      };
    }
  } catch (e) {
    calls.errors.push('importKey hook: ' + e);
  }
  if (window.Worker) {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (msg, ...rest) {
      try {
        if (msg && msg.kind === 'setKey' && msg.data) {
          calls.keyLog.push({
            t: Date.now(),
            identity: msg.data.participantIdentity,
            keyIndex: msg.data.keyIndex,
            isPublisher: !!msg.data.isPublisher,
            raw: rawOf.get(msg.data.key) || null,
          });
        }
      } catch {
        /* observation only */
      }
      return post.call(this, msg, ...rest);
    };
  }

  // ---- peer connections and remote tracks ----------------------------------------------
  function inspectFrame(st, frame) {
    const d = new Uint8Array(frame.data);
    st.total++;
    if (d.length === 0) {
      st.empty++;
      return;
    }
    const sif = calls.sifTrailer;
    if (sif && sif.length && d.length >= sif.length && sif.every((b, i) => d[d.length - sif.length + i] === b)) {
      st.sif++;
      return;
    }
    // LiveKit's frame format: header | ciphertext+tag | IV (12) | IV length (12) | key index.
    if (d.length > 14 && d[d.length - 2] === 12 && d[d.length - 1] < 16) {
      st.trailer++;
      const k = d[d.length - 1];
      if (k !== st.keyIndex) {
        st.keyChanges.push({ t: Date.now(), from: st.keyIndex, to: k });
        st.keyIndex = k;
      }
      return;
    }
    st.other++;
    if (st.otherSamples.length < 8) st.otherSamples.push({ len: d.length, tail: Array.from(d.slice(-4)) });
  }

  function onTrack(e) {
    const track = e.track;
    calls.tracks.push({ track, receiver: e.receiver, at: Date.now() });
    if (cfg.rawFrames && e.receiver && e.receiver.createEncodedStreams) {
      const st = (calls.frames[track.id] = {
        kind: track.kind,
        total: 0,
        empty: 0,
        trailer: 0,
        sif: 0,
        other: 0,
        keyIndex: -1,
        keyChanges: [],
        otherSamples: [],
      });
      try {
        const { readable, writable } = e.receiver.createEncodedStreams();
        readable
          .pipeThrough(
            new TransformStream({
              transform(frame, ctl) {
                try {
                  inspectFrame(st, frame);
                } catch {
                  /* never stall the pipe */
                }
                ctl.enqueue(frame);
              },
            })
          )
          .pipeTo(writable)
          .catch(() => undefined);
      } catch (err) {
        calls.errors.push('createEncodedStreams: ' + err);
      }
    }
  }

  const NativePC = window.RTCPeerConnection;
  if (NativePC) {
    class RecordingPeerConnection extends NativePC {
      constructor(config, ...rest) {
        super(cfg.rawFrames ? Object.assign({}, config, { encodedInsertableStreams: true }) : config, ...rest);
        calls.pcs.push(this);
        this.addEventListener('track', onTrack);
      }
      setConfiguration(config) {
        // The flag cannot change after construction; keep it on every reconfiguration.
        return super.setConfiguration(cfg.rawFrames ? Object.assign({}, config, { encodedInsertableStreams: true }) : config);
      }
    }
    window.RTCPeerConnection = RecordingPeerConnection;
  }

  // ---- measurement ------------------------------------------------------------------------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  calls.tones = cfg.tones || [440, 700, 1000, 1200, 1500];

  // The receiver's own stats, or - when they carry no inbound-rtp entry, as on a page that
  // reads raw encoded frames - the peer connections' entry for the same track.
  async function inbound(x) {
    const why = [];
    let found = await inboundFrom(x.receiver, null, why, 'receiver');
    if (!found) {
      for (const [i, pc] of calls.pcs.entries()) {
        found = await inboundFrom(pc, x.track && x.track.id, why, `pc${i}:${pc.connectionState}`);
        if (found) break;
      }
    }
    // Why a measurement has no stats: what each source answered (evidence only).
    x.statsWhy = found ? null : { track: x.track && x.track.id, readyState: x.track && x.track.readyState, pcs: calls.pcs.length, tried: why };
    return found;
  }
  async function inboundFrom(source, trackId, why, name) {
    try {
      if (!source || !source.getStats) {
        why.push(`${name}: no getStats`);
        return null;
      }
      const report = await source.getStats();
      const inbound = [...report.values()].filter((s) => s.type === 'inbound-rtp');
      if (!inbound.some((s) => !trackId || s.trackIdentifier === trackId)) {
        why.push(`${name}: ${report.size} entries, inbound-rtp for ${JSON.stringify(inbound.map((s) => s.trackIdentifier || s.kind))}`);
      }
      for (const s of report.values()) {
        if (s.type === 'inbound-rtp' && (!trackId || s.trackIdentifier === trackId)) {
          return {
            packetsReceived: s.packetsReceived || 0,
            bytesReceived: s.bytesReceived || 0,
            framesDecoded: s.framesDecoded || 0,
            framesReceived: s.framesReceived || 0,
            totalAudioEnergy: s.totalAudioEnergy || 0,
            concealedSamples: s.concealedSamples || 0,
            totalSamplesReceived: s.totalSamplesReceived || 0,
            jitterBufferEmittedCount: s.jitterBufferEmittedCount || 0,
          };
        }
      }
    } catch (e) {
      why.push(`${name}: ${e && e.message}`); // a stopped receiver
    }
    return null;
  }
  function delta(a, b) {
    if (!a || !b) return null;
    const out = {};
    for (const k of Object.keys(b)) out[k] = Math.round((b[k] - (a[k] || 0)) * 1e6) / 1e6;
    return out;
  }

  async function measureAudio(x, ctx, ms) {
    const stream = new MediaStream([x.track]);
    // Chromium only feeds a remote track into WebAudio while a media element plays it.
    const el = new Audio();
    el.muted = true;
    el.srcObject = stream;
    el.play().catch(() => undefined);
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 16384;
    an.smoothingTimeConstant = 0;
    const sink = ctx.createGain();
    sink.gain.value = 0;
    src.connect(an);
    an.connect(sink);
    sink.connect(ctx.destination);
    const before = await inbound(x);
    const buf = new Float32Array(an.frequencyBinCount);
    const hz = ctx.sampleRate / an.fftSize;
    const hits = Object.fromEntries(calls.tones.map((f) => [f, 0]));
    const peaks = Object.fromEntries(calls.tones.map((f) => [f, -200]));
    let samples = 0;
    let floorSum = 0;
    await sleep(400);
    const end = Date.now() + ms;
    while (Date.now() < end) {
      an.getFloatFrequencyData(buf);
      samples++;
      const lo = Math.floor(100 / hz);
      const hi = Math.min(buf.length - 1, Math.floor(8000 / hz));
      const band = Array.from(buf.subarray(lo, hi), (v) => (Number.isFinite(v) ? v : -200)).sort((a, b) => a - b);
      const floor = band[band.length >> 1];
      floorSum += floor;
      const maxIn = (f0, f1) => {
        let m = -200;
        for (let i = Math.max(0, Math.floor(f0 / hz)); i <= Math.min(buf.length - 1, Math.ceil(f1 / hz)); i++) {
          const v = buf[i];
          if (Number.isFinite(v) && v > m) m = v;
        }
        return m;
      };
      for (const f of calls.tones) {
        const peak = maxIn(f - 20, f + 20);
        if (peak > peaks[f]) peaks[f] = peak;
        // A tone, not noise that happens to have energy there: loud enough to be real, far
        // above the typical level, and a narrow line - its neighbourhood a few bins away
        // is much quieter (decoded ciphertext is broadband and fails this).
        const shoulder = Math.max(maxIn(f - 300, f - 80), maxIn(f + 80, f + 300));
        if (peak > -75 && peak - floor > 30 && peak - shoulder > 25) hits[f]++;
      }
      await sleep(150);
    }
    const after = await inbound(x);
    src.disconnect();
    an.disconnect();
    sink.disconnect();
    el.srcObject = null;
    const tones = {};
    for (const f of calls.tones) tones[f] = samples ? Math.round((hits[f] / samples) * 100) / 100 : 0;
    return {
      kind: 'audio',
      id: x.track.id,
      label: calls.labels[x.track.id] || null,
      muted: x.track.muted,
      samples,
      tones,
      peaks,
      floor: samples ? Math.round(floorSum / samples) : null,
      stats: delta(before, after),
      statsWhy: x.statsWhy || null,
    };
  }

  // Quadrant means of luma, sampled away from the middle band (where the moving marker is).
  function classify(px, w, h) {
    const mean = (x0, x1, y0, y1) => {
      let s = 0;
      let n = 0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = (y * w + x) * 4;
          s += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
          n++;
        }
      return s / n;
    };
    const L = [Math.round(w * 0.1), Math.round(w * 0.4)];
    const R = [Math.round(w * 0.6), Math.round(w * 0.9)];
    const T = [Math.round(h * 0.1), Math.round(h * 0.38)];
    const B = [Math.round(h * 0.62), Math.round(h * 0.9)];
    const tl = mean(L[0], L[1], T[0], T[1]);
    const tr = mean(R[0], R[1], T[0], T[1]);
    const bl = mean(L[0], L[1], B[0], B[1]);
    const br = mean(R[0], R[1], B[0], B[1]);
    const W = (v) => v > 150;
    const K = (v) => v < 90;
    // Mirroring (a local preview setting) would swap left and right; accept either.
    if ((W(tl) && W(bl) && K(tr) && K(br)) || (K(tl) && K(bl) && W(tr) && W(br))) return 'LR';
    if (W(tl) && W(tr) && K(bl) && K(br)) return 'TB';
    if ((W(tl) && W(br) && K(tr) && K(bl)) || (K(tl) && K(br) && W(tr) && W(bl))) return 'DG';
    return 'none';
  }

  async function measureVideo(x, ms) {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.autoplay = true;
    v.style.cssText = 'position:fixed;left:0;bottom:0;width:160px;height:90px;opacity:0.02;pointer-events:none;z-index:2147483647';
    v.srcObject = new MediaStream([x.track]);
    document.body.appendChild(v);
    v.play().catch(() => undefined);
    let presented = 0;
    const onFrame = () => {
      presented++;
      v.requestVideoFrameCallback(onFrame);
    };
    v.requestVideoFrameCallback(onFrame);
    const W = 64;
    const H = 36;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const before = await inbound(x);
    const patterns = {};
    let fresh = 0;
    let seen = 0;
    let size = [0, 0];
    await sleep(400);
    seen = presented;
    const end = Date.now() + ms;
    while (Date.now() < end) {
      // Only frames that were actually presented since the last look count: a stalled
      // decoder leaves its last good picture on the element.
      if (presented !== seen && v.readyState >= 2 && v.videoWidth > 0) {
        seen = presented;
        fresh++;
        size = [v.videoWidth, v.videoHeight];
        g.drawImage(v, 0, 0, W, H);
        const p = classify(g.getImageData(0, 0, W, H).data, W, H);
        patterns[p] = (patterns[p] || 0) + 1;
      }
      await sleep(120);
    }
    const after = await inbound(x);
    v.srcObject = null;
    v.remove();
    return {
      kind: 'video',
      id: x.track.id,
      label: calls.labels[x.track.id] || null,
      muted: x.track.muted,
      fresh,
      patterns,
      size,
      stats: delta(before, after),
      statsWhy: x.statsWhy || null,
    };
  }

  /** Measure every live remote track for `ms`, all at once. */
  calls.measure = async function (ms = 4000) {
    if (!calls.actx) calls.actx = new AudioContext({ sampleRate: 48000 });
    if (calls.actx.state !== 'running') await calls.actx.resume().catch(() => undefined);
    const live = calls.tracks.filter((x) => x.track.readyState === 'live');
    return Promise.all(live.map((x) => (x.track.kind === 'audio' ? measureAudio(x, calls.actx, ms) : measureVideo(x, ms))));
  };

  calls.frameReport = function () {
    const out = {};
    for (const [id, st] of Object.entries(calls.frames)) out[id] = Object.assign({ label: calls.labels[id] || null }, st);
    return out;
  };
})();
