// Serves the production build of the web client (dist/, SPA fallback) and, under /__probe/,
// the pages that join LiveKit as a raw participant. One origin for both; each browser in the
// test is its own process, so nothing is shared between them.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, '..', '..', '..');
const require = createRequire(join(webRoot, 'package.json'));
const lkDist = dirname(require.resolve('livekit-client'));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

const PROBE_FILES = {
  '/__probe/': join(here, '..', 'browser', 'probe.html'),
  '/__probe/probe.js': join(here, '..', 'browser', 'probe.js'),
  '/__probe/instrument.js': join(here, '..', 'browser', 'instrument.js'),
  '/__probe/livekit-client.umd.js': join(lkDist, 'livekit-client.umd.js'),
  '/__probe/livekit-client.e2ee.worker.mjs': join(lkDist, 'livekit-client.e2ee.worker.mjs'),
};

async function isFile(p) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

export function startWebServer({ port, distDir = join(webRoot, 'dist'), config }) {
  const configJs = `window.__STRAFE_CONFIG__ = ${JSON.stringify(config)};\n`;
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = PROBE_FILES[path];
      if (!file && path === '/config.js') {
        res.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'no-store' });
        return res.end(configJs);
      }
      if (!file) {
        const candidate = normalize(join(distDir, path));
        if (!candidate.startsWith(distDir)) {
          res.writeHead(403);
          return res.end();
        }
        file = (await isFile(candidate)) ? candidate : join(distDir, 'index.html');
      }
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
