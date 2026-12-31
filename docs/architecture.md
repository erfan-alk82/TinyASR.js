# Architecture

```mermaid
flowchart LR
  App[Your app or the React hook] --> Engine[Engine, on the page]
  Mic[Microphone] --> Worklet[AudioWorklet] --> Engine
  File[Audio file] --> Decoder[Browser decoder] --> Engine
  Engine <-->|messages| Host[Inference host, in a worker]
  Network[Model host] --> Host
  Cache[Cache Storage] <--> Host
  Host --> Resampler[Resampler, to 16 kHz] --> WASM[TinyASR engine]
```

Permissions, audio capture and decoding must happen on the page. Everything slow happens in one dedicated
worker, so the page stays responsive.

| Path                                                  | Responsibility                                           |
| ----------------------------------------------------- | -------------------------------------------------------- |
| [`src/engine.ts`](../src/engine.ts)                   | `createTinyASR`, one job at a time, disposal             |
| [`src/detect.ts`](../src/detect.ts)                   | `detectLanguage`, in a worker of its own                 |
| [`src/session.ts`](../src/session.ts)                 | A live recording: queue limit, stop, cancel, failure     |
| [`src/audio`](../src/audio)                           | Decoding, capture, the worklet, the resampler            |
| [`src/worker/protocol.ts`](../src/worker/protocol.ts) | The messages between page and worker                     |
| [`src/worker/client.ts`](../src/worker/client.ts)     | The page's side: matches events to jobs                  |
| [`src/worker/host.ts`](../src/worker/host.ts)         | The worker's side: loading, transcription, live sessions |
| [`src/models`](../src/models)                         | Manifest validation, verified downloads, the cache       |
| [`src/wasm`](../src/wasm)                             | The only code that touches WebAssembly memory            |
| [`src/export`](../src/export)                         | Subtitles                                                |
| [`src/react`](../src/react)                           | A state store without React, and a thin hook             |
| [`vendor/tinyasr`](../vendor/tinyasr)                 | The pinned engine binaries, their checksums and license  |

## The upstream engine

`vendor/tinyasr/upstream.json` pins the upstream commit, the engine version and the checksums. Facts the
code relies on, all verified against the real engine:

- It takes mono 32-bit float samples at 16 kHz, one language per recognition.
- It has a recording mode and a streaming mode. Streaming decodes 320 ms chunks and re-decodes the current
  sentence with full context at pauses. That is why one step can take seconds and then catch up.
- Events are `commit` (final words), `partial` (the whole current draft) and `eou` (end of a sentence).
- Words carry times, and `join` when no space precedes them. Chinese and Khmer need this.
- The binary has no imports except a clock. Growing its memory detaches old views, so the adapter makes a
  new view for every access and copies all results.
- Model files are gzip-compressed and are unpacked with `DecompressionStream`.

## Decisions

**The worker and engine are embedded in JavaScript.** Bundlers disagree on how to find worker and
`.wasm` files inside a dependency, and Vite's development server breaks the common pattern. Embedding costs
a third more bytes before compression, and works everywhere without configuration. The engine is a separate
chunk that is loaded on first use. Every file can also be hosted separately.

**Two engine builds.** Browsers with relaxed SIMD get a build that was 25–35% faster in
[our measurement](performance.md). Others get the plain SIMD build. Only one is loaded.

**Cancelling returns at once.** WebAssembly cannot be interrupted. An aborted call rejects immediately, its
late results are ignored, and the worker drops the job at its next check. New work waits for that, at most a
few seconds. The worker is terminated only after a crash or by `dispose()`.

**A crash ends the engine.** After a WebAssembly trap its memory cannot be trusted, so later calls fail with
`WORKER_FAILED` and a new engine is needed.

**Ten seconds of queue.** The original plan was two. On a computer that recognizes faster than real time, a
single step at the end of a sentence already took 2.3 seconds, so two would have stopped healthy sessions.

**Language detection has its own worker.** Detection comes before the choice of a model, so before there is an
engine. A worker that ends afterwards also gives its memory back, which WebAssembly cannot do otherwise.

**The cache is keyed by checksum.** The same model from another host is not downloaded twice, and a
damaged entry is noticed, deleted and downloaded again. The Web Locks API makes tabs share a download.

**Downloads expect trouble.** 30 MB over a phone connection often stop halfway. A download therefore continues with a
`Range` request, tries again after 1, 3 and 8 seconds, and changes to the second host where there is one. Pieces from
different attempts or hosts are safe to combine, because only the digest of the whole file decides.

## Tests

| Suite       | Command                    | What it proves                                                                         |
| ----------- | -------------------------- | -------------------------------------------------------------------------------------- |
| Unit        | `npm test`                 | Logic, with fake workers, microphones and storage                                      |
| Integration | `npm run test:integration` | The real engine and model recognize English and Persian speech, with both builds       |
| Browser     | `npm run test:e2e`         | The playground in Chromium, Firefox and WebKit: files, microphone, offline, no uploads |
| Package     | `npm run test:package`     | The packed package installs, type-checks and bundles in an empty project               |

Playwright's WebKit is not Safari. Its Windows build has no Web Audio, so tests that decode files are
skipped where the API is missing, and WebKit recognizes raw samples instead.

## Differences from the specification

The [original specification](specification.md) was written before the engine was examined.

| Specification                                 | Implementation                                 | Reason                                                                        |
| --------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------- |
| Packages `tinyasr-js` and `@tinyasr-js/react` | One package with a `tinyasr-react/react` entry | One version to install; `tinyasr-js` on npm is another project                |
| pnpm workspace                                | npm                                            | With one package there is no workspace; npm uses the lockfile in Git installs |
| Rust bridge in `crates/`                      | Upstream's own WebAssembly interface           | It already exports everything needed                                          |
| Upstream as a Git submodule                   | Pinned, checksummed binaries                   | The upstream repository holds over 1 GB of models                             |
| Metadata in IndexedDB                         | None                                           | The checksum key is all that is needed                                        |
| Live queue of 2 s                             | 10 s                                           | See above                                                                     |
| Cancellation timeout                          | Immediate return                               | See above                                                                     |
| Timestamps and SRT/VTT in v0.2                | Included                                       | The engine provides times                                                     |
| VitePress site, Changesets                    | Markdown and a hand-written changelog          | Enough for one package; can be added later                                    |

Not implemented yet: the paragraph model, multithreading, incremental decoding of long files.
