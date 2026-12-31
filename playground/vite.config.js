import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');

/** Only this site and the model host, for the page and for the recognizer's worker. */
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self' https://huggingface.co https://*.hf.co https://raw.githubusercontent.com",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  'media-src blob:',
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const contentSecurityPolicy = () => ({
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
      injectTo: 'head-prepend',
    },
  ],
});

/** Writes sw.js with the list of built files, so the page itself opens offline. */
const serviceWorker = () => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    const files = [
      './',
      './icon.svg',
      ...Object.keys(bundle).filter((name) => name !== 'index.html'),
    ];
    const version = files
      .join('|')
      .split('')
      .reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
    const source = `const CACHE = 'tinyasr-playground-${version.toString(36)}';
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', (event) =>
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (event) =>
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names
      .filter((name) => name.startsWith('tinyasr-playground-') && name !== CACHE)
      .map((name) => caches.delete(name))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const cached = () => caches.open(CACHE).then((cache) => cache.match(request, { ignoreSearch: true }));
  event.respondWith(request.mode === 'navigate'
    ? fetch(request).catch(async () => (await cached()) ?? Response.error())
    : cached().then((response) => response ?? fetch(request)));
});
`;
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
});

export default defineConfig({
  base: './',
  plugins: [react(), contentSecurityPolicy(), serviceWorker()],
  resolve: {
    alias: [
      { find: /^tinyasr-react\/assets\/(.*)$/, replacement: `${dist}/assets/$1` },
      { find: /^tinyasr-react\/react$/, replacement: `${dist}/react.js` },
      { find: /^tinyasr-react$/, replacement: `${dist}/index.js` },
    ],
    dedupe: ['react', 'react-dom'],
  },
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 1_500 },
  server: { fs: { allow: ['..'] } },
});
