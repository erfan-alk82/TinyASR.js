# API reference

```ts
import {
  createTinyASR,
  detectLanguage,
  decodeAudio,
  toWAV,
  getCapabilities,
  listModels,
  clearModelCache,
  toSRT,
  toVTT,
  TinyASRError,
} from 'tinyasr-react';
import { useTinyASR } from 'tinyasr-react/react';
```

- [`createTinyASR`](#createtinyasroptions)
- [`transcribe`](#asrtranscribeinput-options), [`startMicrophone`](#asrstartmicrophoneoptions),
  [`dispose`](#asrdispose)
- [`useTinyASR`](#usetinyasroptions)
- [`detectLanguage`](#detectlanguageinput-options)
- [`decodeAudio`](#decodeaudioinput-options), [`toWAV`](#towavpcm)
- [`toSRT`, `toVTT`](#tosrttranscript-options-tovtttranscript-options)
- [`getCapabilities`](#getcapabilities), [`listModels`](#listmodelsoptions),
  [`clearModelCache`](#clearmodelcache)
- [Types](#types) and [errors](#errors)

## `createTinyASR(options)`

Loads the model for a language, from the cache or the network, and starts an engine in its own worker.
Resolves to a `TinyASR`.

### Options

| Option        | Type                                     | Default       | Meaning                                                             |
| ------------- | ---------------------------------------- | ------------- | ------------------------------------------------------------------- |
| `language`    | `string`                                 | required      | One language code, such as `en` or `fa`. See [languages](models.md) |
| `model`       | `string`                                 | by language   | A model id, when several models know the language                   |
| `signal`      | `AbortSignal`                            |               | Aborts loading. It has no effect once the engine is ready           |
| `onProgress`  | `(progress: Progress) => void`           |               | Loading and file transcription progress                             |
| `cache`       | `boolean`                                | `true`        | Keep the model in Cache Storage                                     |
| `limits`      | `{ maxFileBytes?, maxDurationSeconds? }` | 50 MiB, 600 s | Larger input rejects with `AUDIO_TOO_LARGE`                         |
| `manifestUrl` | `string`                                 | built in      | A [self-hosted](deployment.md#host-the-models-yourself) model list  |
| `wasmUrl`     | `string`                                 | built in      | A self-hosted engine binary                                         |
| `workerUrl`   | `string`                                 | built in      | A self-hosted worker script                                         |
| `workletUrl`  | `string`                                 | built in      | A self-hosted microphone script                                     |

`asr.info` describes what was loaded: `modelId`, `language` (the model's own code), `engineVersion`,
`runtime` (`simd`, `relaxed-simd` or `custom`) and `fromCache`.

To change the language, dispose the engine and create another one.

## `asr.transcribe(input, options?)`

Recognizes a whole recording. Resolves to a [`Transcript`](#types).

- `input`: a `Blob` or `File` in a format the browser can decode, an `AudioBuffer`, or
  `{ samples: Float32Array, sampleRate: number }` with mono samples in [-1, 1]. Your samples are
  copied, not changed.
- `options.signal`: aborts at once with `ABORTED`. The engine stays usable.
- `options.onSegment`: receives each finished `Segment` in order, while the rest is still being recognized.
  The first one usually comes after a few seconds, however long the recording is.

Silence gives an empty `text` and no segments.

## `asr.startMicrophone(options?)`

Asks for the microphone and starts recognizing. Call it from a user gesture such as a click. Resolves
to a `Session` when recording has started.

| Option      | Called with                                                                             |
| ----------- | --------------------------------------------------------------------------------------- |
| `onPartial` | The current draft, a `Segment`. It replaces the previous draft; empty text clears it    |
| `onFinal`   | A finished `Segment`. It never changes afterwards and is reported exactly once          |
| `onLevel`   | The loudness of each audio block, 0 to 1, about 23 times a second                       |
| `onAudio`   | A copy of each audio block and its sample rate, to draw it or keep the recording        |
| `onError`   | The error that ended the session. The microphone is already released                    |
| `signal`    | An `AbortSignal`; aborting is the same as `cancel()`, also during the permission prompt |

`Session` has two methods, and both release the microphone:

- `stop()` recognizes the audio still waiting and resolves to the whole `Transcript`. On slower devices
  that can take a few seconds.
- `cancel()` drops unfinished work. A later `stop()` rejects with `ABORTED`.

## `asr.dispose()`

Ends the worker and frees its memory (about 80 MB with a model). Work in progress rejects with
`DISPOSED`, and the microphone is released. Calling it again does nothing.

## `useTinyASR(options)`

The options are those of `createTinyASR` without `signal` and `onProgress`. Changing one of them
disposes the engine and returns to `idle`.

State:

| Field        | Meaning                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| `status`     | `idle`, `loading` (also while the browser asks for permission), `ready`, `recording`, `processing` or `error` |
| `text`       | Final text so far, also while a file is transcribed                                                           |
| `partial`    | The draft that follows `text`                                                                                 |
| `segments`   | Final segments so far                                                                                         |
| `transcript` | The complete `Transcript`, after `stop` or `transcribe`                                                       |
| `progress`   | The latest `Progress` while loading or transcribing                                                           |
| `info`       | What was loaded, as in `asr.info`                                                                             |
| `error`      | The last `TinyASRError`. The next operation clears it                                                         |

Methods never reject; failures are in `error`. All of them keep their identity between renders.

| Method              | Effect                                                                          |
| ------------------- | ------------------------------------------------------------------------------- |
| `load()`            | Loads the model. Resolves to whether the engine is ready                        |
| `start(options?)`   | Records, and loads first if needed. Accepts `onLevel` and `onAudio`             |
| `stop()`            | Ends recording. Resolves to the `Transcript`                                    |
| `transcribe(input)` | Recognizes a recording, and loads first if needed. Resolves to the `Transcript` |
| `cancel()`          | Drops the current operation. A loaded engine stays loaded                       |
| `reset()`           | Drops the engine and all results                                                |

After an error with `recoverable: true`, such as a denied microphone, `status` returns to `ready` if an
engine is loaded. After other errors it is `error`; `load()` starts over.

Unmounting releases everything.

## `detectLanguage(input, options?)`

Tells which language is spoken in a recording, so that you can load one matching model. Takes the same input
as `transcribe`. Resolves to `{ language, confidence }`, or to `undefined` when nobody speaks.

```ts
const detected = await detectLanguage(file, { languages: ['en', 'fa', 'ar'] });
```

- `languages`: the codes to choose from. Fewer choices are more reliable. Default: every language of the
  manifest. One of them is always returned when there is speech, so a low `confidence` (0 to 1) can mean that
  the real language is not among them.
- `signal`, `onProgress`, `cache`, `limits`, `manifestUrl`, `wasmUrl` and `workerUrl` work as in
  [`createTinyASR`](#options).

It listens to at most 30 seconds of speech, from the first minute in which somebody speaks. The first use
downloads 5.8 MB, of which the recognizers need 1.9 MB too. It runs in a worker of its own, which ends
afterwards, so it needs no engine and can run beside one.

## `decodeAudio(input, options?)`

Resolves to the mono samples of a recording as `{ samples, sampleRate }`. Pass that to `transcribe` or
`detectLanguage`, and use the same samples to draw a waveform, without decoding the file twice. Files come out
at 16 kHz. Accepts `limits` and `signal`. Samples that you pass in are returned as they are, not copied.

## `toWAV(pcm)`

Returns `{ samples, sampleRate }` as a 16-bit mono WAV `Blob`, for example to play or download a recording that
was collected with `onAudio`.

## `toSRT(transcript, options?)`, `toVTT(transcript, options?)`

Return subtitle files as strings. Cues break at sentence ends and before they exceed
`maxCharacters` (84) or `maxSeconds` (6). A segment without valid timestamps throws
`INVALID_ARGUMENT`; times are never made up.

## `getCapabilities()`

Returns what the browser offers, without asking for permissions. `supported` means files can be
transcribed; `microphone` means live recognition is possible. The other fields say why not:
`webAssembly`, `simd`, `relaxedSimd`, `worker`, `audioDecoding`, `audioWorklet`, `cacheStorage`,
`secureContext`. On a server, `supported` is `false`.

## `listModels(options?)`

Resolves to `{ id, languages, defaultFor, bytes, cached }[]`. `defaultFor` lists the languages for which
this model is chosen without a `model` option. Pass `{ manifestUrl }` for a self-hosted list.

## `downloadModel(options)`

Downloads what a language needs and keeps it for offline use, without starting an engine. Rejects if the browser
cannot store it.

| Option        | Type                 | Default               |                                         |
| ------------- | -------------------- | --------------------- | --------------------------------------- |
| `language`    | `string`             | required              | As for `createTinyASR`                  |
| `model`       | `string`             | the manifest's choice | As for `createTinyASR`                  |
| `manifestUrl` | `string`             | built in              | As for `createTinyASR`                  |
| `onProgress`  | `(progress) => void` |                       | Bytes received, with phase `download`   |
| `signal`      | `AbortSignal`        |                       | Stops it. The next call continues there |

All downloads, not only these, retry after a failure and continue where they stopped. What an interrupted download has
received is kept in pieces of 4 MB, so the next attempt continues there, also after a reload.

## `getDownloadSize(options)`

Resolves to `{ total, remaining }` in bytes for the same `language`, `model` and `manifestUrl`, to ask before a large
download. `remaining` is 0 when everything is on the device.

## `clearModelCache()`

Deletes all cached models, and what unfinished downloads left. Engines that are already loaded keep working.

## Types

```ts
interface Transcript {
  text: string;
  language: string; // the model's own code, for example "uz-Latn"
  duration: number; // of the audio, in seconds
  segments: Segment[];
}

interface Segment {
  id: string;
  text: string;
  start?: number; // seconds from the start of the input
  end?: number;
  words?: Word[];
}

interface Word {
  text: string;
  start: number;
  end: number;
  join?: boolean; // written without a space before it, as in Chinese or Khmer
}

interface Progress {
  phase: 'download' | 'verify' | 'initialize' | 'transcribe';
  loaded: number; // bytes, or seconds of audio for "transcribe"
  total?: number;
}
```

Use `transcript.text` rather than joining `words` with spaces, which is wrong for some languages.

## Errors

Everything rejects with a `TinyASRError`, which has `code`, `message`, `recoverable` and sometimes
`cause`. `recoverable: false` means a new engine, or another browser, is needed.

| Code                     | Meaning                                             | What to do                                             |
| ------------------------ | --------------------------------------------------- | ------------------------------------------------------ |
| `UNSUPPORTED_BROWSER`    | A needed browser feature is missing                 | Check `getCapabilities()`; use HTTPS                   |
| `INVALID_ARGUMENT`       | Unknown language or model, or invalid samples       | Fix the call; see `listModels()`                       |
| `MODEL_DOWNLOAD_FAILED`  | Every host failed several times, or no connection   | Retry later; it continues where it stopped             |
| `MODEL_INTEGRITY_FAILED` | The file is not the expected one                    | Retry; check a self-hosted server's compression        |
| `MODEL_INCOMPATIBLE`     | The manifest or model is for another engine version | Use matching versions                                  |
| `MIC_PERMISSION_DENIED`  | The user or browser refused the microphone          | Explain how to allow it in the site settings           |
| `MIC_UNAVAILABLE`        | No microphone, or it was unplugged                  | Choose another one, or offer files                     |
| `AUDIO_DECODE_FAILED`    | The browser cannot read the file                    | Try WAV or MP3                                         |
| `AUDIO_TOO_LARGE`        | The input is over the limits                        | Split it, or raise `limits`                            |
| `AUDIO_OVERRUN`          | Recognition fell 10 s behind the microphone         | Use a faster device, or record first and transcribe it |
| `BUSY`                   | Another recognition runs on this engine             | Wait for it or cancel it                               |
| `ABORTED`                | You cancelled                                       | Nothing                                                |
| `WORKER_FAILED`          | The worker crashed or could not start               | Create a new engine; check the CSP                     |
| `DISPOSED`               | The engine was disposed                             | Create a new engine                                    |
