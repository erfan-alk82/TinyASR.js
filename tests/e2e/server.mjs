/**
 * Static server for the browser tests. The playground is under a subpath, as on GitHub Pages, and
 * the models come from .cache/models, so tests need no network.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fromRoot, readManifest } from '../../scripts/lib.mjs';

const BASE = '/TinyASR.js/';
const MODEL_ID = 'en-fa';
const ROUTES = [
  [`${BASE}models/`, fromRoot('.cache/models')],
  [BASE, fromRoot('playground/dist-e2e')],
  ['/examples/', fromRoot('examples')],
  ['/dist/', fromRoot('dist')],
];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
};

const builtIn = await readManifest();
const manifest = JSON.stringify({
  ...builtIn,
  baseUrl: undefined,
  defaults: {},
  models: builtIn.models.filter(({ id }) => id === MODEL_ID),
});

async function findFile(pathname) {
  const route = ROUTES.find(([prefix]) => pathname.startsWith(prefix));
  if (!route) return undefined;
  const [prefix, directory] = route;
  const file = path.join(directory, pathname.slice(prefix.length) || 'index.html');
  const info = file.startsWith(directory + path.sep) && (await stat(file).catch(() => undefined));
  return info && info.isFile() ? { file, size: info.size } : undefined;
}

createServer(async (request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  if (pathname === `${BASE}models/manifest.json`) {
    response.writeHead(200, { 'content-type': TYPES['.json'] }).end(manifest);
    return;
  }
  const found = await findFile(pathname);
  if (!found) {
    response.writeHead(404).end();
    return;
  }
  const type = TYPES[path.extname(found.file)] ?? 'application/octet-stream';
  response.writeHead(200, { 'content-type': type, 'content-length': found.size });
  createReadStream(found.file).pipe(response);
}).listen(4173, '127.0.0.1');
