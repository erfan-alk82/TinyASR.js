# API reference

```ts
import {
  createTinyASR,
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

Silence gives an empty `text` and no segments.

## `asr.startMicrophone(options?)`

Asks for the microphone and starts recognizing. Call it from a user gesture such as a click. Resolves
to a `Session` when recording has started.

| Option      | Called with                                                                             |
| ----------- | --------------------------------------------------------------------------------------- |
| `onPartial` | The current draft, a `Segment`. It replaces the previous draft; empty text clears it    |
| `onFinal`   | A finished `Segment`. It never changes afterwards and is reported exactly once          |
| `onLevel`   | The loudness of each audio block, 0 to 1, about 23 times a second                       |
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
| `text`       | Final text so far                                                                                             |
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
| `start(options?)`   | Records, and loads first if needed. Accepts `onLevel`                           |
| `stop()`            | Ends recording. Resolves to the `Transcript`                                    |
| `transcribe(input)` | Recognizes a recording, and loads first if needed. Resolves to the `Transcript` |
| `cancel()`          | Drops the current operation. A loaded engine stays loaded                       |
| `reset()`           | Drops the engine and all results                                                |

After an error with `recoverable: true`, such as a denied microphone, `status` returns to `ready` if an
engine is loaded. After other errors it is `error`; `load()` starts over.

Unmounting releases everything.

## `toSRT(transcript, options?)`, `toVTT(transcript, options?)`

Return subtitle files as strings. Cues break at sentence ends and before they exceed
`maxCharacters` (84) or `maxSeconds` (6). A segment without valid timestamps throws
`INVALID_ARGUMENT`; times are never made up.

## `getCapabilities()`

Returns what the browser offers, without asking for permissions. `supported` means files can be
transcribed; `microphone` means live recognition is possible. The other fields say why not:
`webAssembly`, `simd`, `relaxedSimd`, `worker`, `audioDecoding`, `audioWorklet`, `cacheStorage`,
`secureContext`. On a server, everything is `false`.

## `listModels(options?)`

Resolves to `{ id, languages, defaultFor, bytes, cached }[]`. `defaultFor` lists the languages for which
this model is chosen without a `model` option. Pass `{ manifestUrl }` for a self-hosted list.

## `clearModelCache()`

Deletes all cached models. Engines that are already loaded keep working.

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
| `MODEL_DOWNLOAD_FAILED`  | The network or host failed, or stalled for 30 s     | Retry                                                  |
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
