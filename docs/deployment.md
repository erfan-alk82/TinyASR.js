# Deployment

The defaults need no configuration: the worker and engine are inside the package, and models come from
Hugging Face. This page is for sites with a Content Security Policy, their own model host, or offline use.

## Requirements

Serve the page over HTTPS. Browsers offer the microphone, the model cache and checksum verification only
on secure pages; `localhost` counts as secure.

No special headers are needed. The engine uses one thread, so it does not need cross-origin isolation
(COOP and COEP), and static hosts such as GitHub Pages work.

If your page sends a `Permissions-Policy` header, allow the microphone: `microphone=(self)`.

## Content Security Policy

With the default settings, add these sources:

```
script-src 'self' blob: 'wasm-unsafe-eval';
worker-src 'self' blob:;
connect-src 'self' https://huggingface.co https://*.hf.co https://raw.githubusercontent.com;
media-src blob:;
```

- `'wasm-unsafe-eval'` allows compiling WebAssembly. It does not allow `eval` of JavaScript.
- `blob:` in `script-src` is only for the microphone script, `blob:` in `worker-src` for the worker.
- `https://*.hf.co` is where Hugging Face redirects downloads.
- `https://raw.githubusercontent.com` is the second host of 23 models and the voice detector. Without it, downloads work as
  long as Hugging Face does.
- `media-src blob:` lets the library read a file's duration before decoding it.

To drop `blob:` from `script-src`, host the microphone script and pass its URL:

```ts
import workletUrl from 'tinyasr-react/assets/pcm.worklet.js?url'; // Vite; other bundlers differ

await createTinyASR({ language: 'en', workletUrl });
```

`tinyasr-react/assets/worker.js` can be hosted the same way with `workerUrl`. Think twice before you do: a
`blob:` worker inherits the page's policy, but a hosted worker follows only the
`Content-Security-Policy` header of its own response. Send that header with it, or the worker may connect
anywhere.

Self-hosted scripts must come from the same version of the package. A different worker is refused.

## Host the models yourself

1. Copy `node_modules/tinyasr-react/dist/assets/manifest.json` to your server.
2. Keep the entries you need in `models`, and remove `baseUrl` and every `mirrors`. URLs then resolve against the location of
   the manifest. Entries in `defaults` must name models you kept.
3. Download those files and `silero_vad.onnx.gz` from the original `baseUrl` and put them next to the
   manifest.
4. For `detectLanguage`, download `tinylid.bin.gz` too. Otherwise remove `languageDetector` from the manifest.
5. Pass the manifest:

```ts
await createTinyASR({ language: 'fa', manifestUrl: '/models/manifest.json' });
```

Four things to check on the server:

- **No `Content-Encoding` for `.gz` files.** Some servers mark them as compressed transport, and the
  browser then unpacks them before the library can verify them. The result is `MODEL_INTEGRITY_FAILED`.
- **CORS**, if the models are on another origin: `Access-Control-Allow-Origin`.
- **HTTPS.** Plain HTTP is accepted only for `localhost`.
- **Range requests**, so that interrupted downloads can continue. Most servers support them. Without them a download
  starts again.

To have a second host of your own, list its base address in `mirrors` next to `models`.

Keep the Apache-2.0 license text with the models you redistribute.

## Offline use

The library caches models, and [`downloadModel`](api.md#downloadmodeloptions) fetches them ahead of use. Your application must cache itself, usually with a service worker: the page,
its scripts and the engine chunk (`wasm-simd` or `wasm-relaxed-simd`, about 1.2 MB, 0.4 MB compressed).
[`playground/vite.config.js`](../playground/vite.config.js) has a small service worker that does this.

A custom `manifestUrl` is fetched on every load, so cache that file too. The built-in manifest needs no
request.

Browsers may delete cached data when space runs out. `navigator.storage.persist()` asks them not to.
Private windows forget the models: Safari's may do so as soon as an engine is disposed.

## Next.js and other server-side rendering

Importing `tinyasr-react` and `tinyasr-react/react` on a server is safe. Call `createTinyASR` only in the
browser, from an event handler or effect. In the App Router, put the component that uses the hook in a
file with `'use client'`. See [`examples/nextjs`](../examples/nextjs).
