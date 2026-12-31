# TinyASR.js

Speech to text in the browser. The audio stays on the user's device.

**[Try it in the playground](https://erfan-alk82.github.io/TinyASR.js/)**: speak or choose a file, no installation needed.

[![CI](https://github.com/erfan-alk82/TinyASR.js/actions/workflows/ci.yml/badge.svg)](https://github.com/erfan-alk82/TinyASR.js/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/tinyasr-react)](https://www.npmjs.com/package/tinyasr-react)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

TinyASR.js is a TypeScript SDK and React hook for [TinyASR](https://github.com/dkaraush/tinyasr), a
small speech recognizer compiled to WebAssembly. There is no server, API key or per-minute fee.

- **Private.** Recognition runs in a Web Worker on the device. Nothing is uploaded or logged.
- **Files and live microphone.** Drafts appear while the user speaks, and the text of a long file sentence by
  sentence.
- **75 languages**, including English and Persian. Each model is a 30–40 MB download.
- **Language detection**, so an app can ask for the right model.
- **Downloads that finish.** Interrupted downloads continue where they stopped, also after a reload.
- **Offline** after the first use. Models are checksum-verified and cached.
- **Word timestamps**, with SRT and VTT subtitle export, and the audio itself to draw or play.
- **No bundler setup.** The worker and the WebAssembly engine are part of the package.

> **Status: experimental (0.4).** The API may still change. See [what is tested](#browser-support).

## Install

```sh
npm install tinyasr-react
```

It works with and without React. React is needed only for the hook in `tinyasr-react/react`.

Every [release](https://github.com/erfan-alk82/TinyASR.js/releases) also has the same package file attached.

The npm package `tinyasr-js` is a [different project](https://github.com/yb/tinyasr-js) with another API.

## Quick start

```ts
import { createTinyASR } from 'tinyasr-react';

const asr = await createTinyASR({
  language: 'fa',
  onProgress: ({ phase, loaded, total }) => console.log(phase, loaded, total),
});

const { text } = await asr.transcribe(file); // a File, Blob, AudioBuffer or PCM samples
await asr.dispose();
```

### Live microphone

```ts
// Call this from a click, so the browser may ask for the microphone.
const session = await asr.startMicrophone({
  onPartial: ({ text }) => showDraft(text), // replaces the previous draft
  onFinal: ({ text }) => append(text), // each finished segment, once
  onError: (error) => showError(error.message),
});

const transcript = await session.stop();
```

### React

```tsx
import { useTinyASR } from 'tinyasr-react/react';

export function Dictation() {
  const asr = useTinyASR({ language: 'fa' });
  const isRecording = asr.status === 'recording';
  return (
    <section>
      <button onClick={() => void (isRecording ? asr.stop() : asr.start())}>
        {isRecording ? 'Stop' : 'Record'}
      </button>
      <p dir="auto" aria-live="polite">
        {asr.text} {asr.partial}
      </p>
      {asr.error && <p role="alert">{asr.error.message}</p>}
    </section>
  );
}
```

Nothing is downloaded, and no permission is requested, until `load`, `start` or `transcribe` is
called. The hook works with server-side rendering and StrictMode.

### Long files

```ts
const { text } = await asr.transcribe(file, {
  onSegment: (segment) => append(segment.text), // while the rest is still being recognized
});
```

### Unknown language

```ts
import { createTinyASR, detectLanguage } from 'tinyasr-react';

const detected = await detectLanguage(file); // { language: 'fa', confidence: 0.94 }
if (detected) await createTinyASR({ language: detected.language });
```

This downloads a detection model of 4 MB instead of trying recognizers of 30 MB each.

### Subtitles

```ts
import { toSRT, toVTT } from 'tinyasr-react';

const srt = toSRT(await asr.transcribe(file));
```

More in [`examples`](examples): plain JavaScript, React and Next.js.

## Documentation

| Guide                                  | About                                                         |
| -------------------------------------- | ------------------------------------------------------------- |
| [API reference](docs/api.md)           | Every function, option, type and error code                   |
| [Languages and models](docs/models.md) | Which model a language uses, sizes, and choosing another one  |
| [Deployment](docs/deployment.md)       | Hosting models yourself, Content Security Policy, offline use |
| [Architecture](docs/architecture.md)   | How it works, and why                                         |
| [Performance](docs/performance.md)     | Measured speed and how to repeat the measurement              |

## Browser support

The recognizer needs WebAssembly SIMD, Web Workers, `DecompressionStream` and a secure page (HTTPS or
localhost). Chrome and Edge 91+, Firefox 113+ and Safari 16.4+ have them. Call `getCapabilities()` to
check before you offer the feature.

These combinations run in the automated tests, with the real engine and real speech:

| Engine              | Files                                   | Microphone                       | Cache |
| ------------------- | --------------------------------------- | -------------------------------- | ----- |
| Chromium            | Yes                                     | Yes, with a simulated microphone | Yes   |
| Firefox             | Yes                                     | Not automated                    | Yes   |
| WebKit (Playwright) | See [notes](docs/architecture.md#tests) | Not automated                    | Yes   |

Real phones and Safari itself have not been tested yet. Reports are welcome.

## Limits

- One language per engine. `detectLanguage` can choose it for a recording, but not during live speech.
- One recognition at a time per engine. Another call rejects with `BUSY`.
- Files up to 50 MiB and 10 minutes by default; [`limits`](docs/api.md#options) changes that. The
  browser decides which audio formats work. WAV and MP3 are safe choices.
- Live recognition needs a reasonably fast device. If it falls 10 seconds behind, it stops with
  `AUDIO_OVERRUN` instead of losing words.
- Accuracy depends on the language and the recording. Upstream publishes
  [benchmarks](https://dkaraush.github.io/tinyasr/benchmark.html).

## Privacy

Audio and transcripts never leave the page, and there is no telemetry. The first use of a language
downloads its model from Hugging Face, or from GitHub if that fails. They see an ordinary file request with the
user's IP address.
You can [host the models yourself](docs/deployment.md#host-the-models-yourself) to avoid that.

## Contributing

Bug reports, language feedback and pull requests are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md). Please report security problems [privately](SECURITY.md).

```sh
git clone https://github.com/erfan-alk82/TinyASR.js.git
cd TinyASR.js
npm install
npm --prefix playground install
npm run dev
```

## Related

[TinyTranslate.js](https://github.com/erfan-alk82/TinyTranslate.js) translates text in the browser in the same way.

## License

[Apache-2.0](LICENSE). The engine and models are by the TinyASR authors, also under Apache-2.0; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). This is an independent project. It is not affiliated
with or endorsed by Telegram or the TinyASR authors.
