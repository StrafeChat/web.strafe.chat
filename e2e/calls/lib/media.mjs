// Known media for Chromium's fake capture devices. Every participant sends a signal that
// identifies it - a pure tone at its own frequency and a two-tone picture with its own
// layout - so a receiver can tell "I decoded A's media" apart from "I decoded something":
// a decoder fed ciphertext produces noise, never a 440 Hz tone or a half-white frame.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const SAMPLE_RATE = 48_000;

/** Who sends what. `pattern` is matched by browser/instrument.js's classify(). */
export const SIGNALS = {
  A: { tone: 440, pattern: 'LR' }, // left half white, right half black
  B: { tone: 700, pattern: 'TB' }, // top half white, bottom half black
  C: { tone: 1000, pattern: 'DG' }, // top-left and bottom-right white
  P: { tone: 1500, pattern: null }, // the plaintext publisher (audio only)
  D: { tone: 1200, pattern: 'LR' }, // never gets a call; any signal works
};

export const ALL_TONES = Object.values(SIGNALS).map((s) => s.tone);

/** Two seconds of a sine, an integer number of cycles so Chromium's loop has no seam. */
export function writeToneWav(path, hz, seconds = 2, amplitude = 0.3) {
  const n = SAMPLE_RATE * seconds;
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE) * amplitude * 32767), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(SAMPLE_RATE, 24);
  h.writeUInt32LE(SAMPLE_RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([h, data]));
}

/**
 * A Y4M clip: the participant's two-tone layout, plus a grey square sliding along the
 * horizontal middle band (which classify() never samples) so every frame differs and the
 * encoder keeps producing real frames.
 */
export function writePatternY4m(path, pattern, { width = 640, height = 360, frames = 30, fps = 15 } = {}) {
  const WHITE = 235;
  const BLACK = 16;
  const ySize = width * height;
  const cSize = (width / 2) * (height / 2);
  const chunks = [Buffer.from(`YUV4MPEG2 W${width} H${height} F${fps}:1 Ip A1:1 C420jpeg\n`)];
  for (let f = 0; f < frames; f++) {
    const y = Buffer.alloc(ySize);
    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) {
        const left = c < width / 2;
        const top = r < height / 2;
        let white;
        if (pattern === 'LR') white = left;
        else if (pattern === 'TB') white = top;
        else white = left === top; // DG
        y[r * width + c] = white ? WHITE : BLACK;
      }
    }
    const sq = 40;
    const x0 = Math.floor(((width - sq) * f) / Math.max(1, frames - 1));
    const y0 = Math.floor(height / 2 - sq / 2);
    for (let r = y0; r < y0 + sq; r++) for (let c = x0; c < x0 + sq; c++) y[r * width + c] = 128;
    chunks.push(Buffer.from('FRAME\n'), y, Buffer.alloc(cSize, 128), Buffer.alloc(cSize, 128));
  }
  writeFileSync(path, Buffer.concat(chunks));
}

/** Write every participant's files into dir; returns { A: { wav, y4m }, ... }. */
export function writeAllMedia(dir) {
  const out = {};
  for (const [who, s] of Object.entries(SIGNALS)) {
    const wav = join(dir, `tone-${who}.wav`);
    const y4m = join(dir, `video-${who}.y4m`);
    writeToneWav(wav, s.tone);
    writePatternY4m(y4m, s.pattern ?? 'LR');
    out[who] = { wav, y4m };
  }
  return out;
}
