> **This is the original design specification, kept for reference.** It was written before the code.
> For what exists today, read the [README](../README.md) and the [API reference](api.md).
> [Where the implementation differs](architecture.md#differences-from-the-specification) lists every
> deliberate change.

# TinyASR.js

> Speech recognition for the web. Your voice stays on your device.

**Status: proposed open-source project / implementation specification.** Packages, APIs and commands below describe the intended implementation, not an already published or tested library.

TinyASR.js is a TypeScript SDK and React integration for local speech-to-text powered by [TinyASR](https://github.com/dkaraush/tinyasr). It makes browser-native recognition accessible without a backend, API key or per-minute fees.

## Why?

Browser speech APIs do not consistently guarantee local processing. Cloud transcription introduces network dependency and recurring costs. TinyASR.js provides an explicit local execution path, reusable audio capture, model management, typed results and an interactive playground.

## Upstream foundation

- [Rust engine and source](https://github.com/dkaraush/tinyasr)
- [Browser demo](https://dkaraush.github.io/tinyasr/web/)
- [Model distribution](https://huggingface.co/TelegramMessenger/TinyASR)
- [Upstream benchmarks](https://dkaraush.github.io/tinyasr/benchmark.html)

Upstream documents quantized Zipformer models of roughly 30–38 MiB compressed, 75 languages/script variants, streaming and second-pass recognition, VAD and word timestamps. Persian is explicitly supported. These are upstream capabilities, not verified SDK performance claims. Pin a commit and inspect its browser implementation before designing the binding. Do not assume the native C API is directly exported by WASM.

## Scope and release plan

| Capability                                     | Target                                |
| ---------------------------------------------- | ------------------------------------- |
| File and PCM transcription                     | MVP                                   |
| Live microphone, partial/final results         | MVP                                   |
| English and Persian model selection            | MVP                                   |
| Worker-based inference, cancellation, progress | MVP                                   |
| Local model cache, offline reuse               | MVP                                   |
| React hook, vanilla JS example, playground     | MVP                                   |
| Word timestamps and SRT/VTT export             | v0.2, subject to binding verification |
| Second-pass refinement, language detection     | v0.2                                  |
| Threaded WASM, broader model catalog           | v0.3                                  |
| Node.js, speaker diarization, translation      | Out of initial scope                  |

## Proposed installation

```sh
npm install tinyasr-js
npm install @tinyasr-js/react
```

Names are provisional; verify npm availability and ownership before publishing. React is optional and must not be a dependency of the core package.

## Quick start (target API)

```ts
import { createTinyASR } from 'tinyasr-js';

const asr = await createTinyASR({
  language: 'fa',
  onProgress: (p) => console.log(p.phase, p.loaded, p.total),
});
try {
  const file = document.querySelector<HTMLInputElement>('input[type=file]')!.files![0];
  const result = await asr.transcribe(file);
  console.log(result.text);
} finally {
  await asr.dispose();
}
```

### Live microphone

```ts
const asr = await createTinyASR({ language: 'en' });
// Invoke start from a user gesture in the actual UI.
const session = await asr.startMicrophone({
  onPartial: ({ text }) => console.log('Draft:', text),
  onFinal: ({ text }) => console.log('Final segment:', text),
  onError: console.error,
});
// On Stop button:
const result = await session.stop();
await asr.dispose();
```

### React

```tsx
import { useTinyASR } from '@tinyasr-js/react';

export function Dictation() {
  const asr = useTinyASR({ language: 'fa' });
  return (
    <section>
      <button
        onClick={() => void asr.load()}
        disabled={asr.status !== 'idle' && asr.status !== 'error'}
      >
        Load model
      </button>
      <button onClick={() => void asr.start()} disabled={asr.status !== 'ready'}>
        Record
      </button>
      <button onClick={() => void asr.stop()} disabled={asr.status !== 'recording'}>
        Stop
      </button>
      <button
        onClick={() => void asr.cancel()}
        disabled={!['loading', 'recording', 'processing'].includes(asr.status)}
      >
        Cancel
      </button>
      <p dir="auto" aria-live="polite">
        {asr.text} {asr.partial}
      </p>
      {asr.error && <p role="alert">{asr.error.message}</p>}
    </section>
  );
}
```

Hook methods catch operational errors and expose them in state; core methods reject with typed errors. No automatic microphone permission request on mount.

## Architecture

```mermaid
flowchart LR
  App[Web app / React hook] --> SDK[TypeScript SDK]
  Mic[Microphone] --> Worklet[AudioWorklet]
  File[Audio file] --> Decode[Browser audio decoder]
  Worklet --> SDK
  Decode --> SDK
  SDK --> Worker[Dedicated Web Worker]
  Worker --> DSP[Downmix and resample]
  DSP --> WASM[TinyASR WASM adapter]
  Cache[Versioned model cache] --> Worker
  WASM --> Worker
  Worker --> SDK
```

Keep DOM and permissions on the main thread, capture lightweight in the audio worklet, and inference in a dedicated worker. No synchronous inference on the UI thread. One engine instance owns one worker and at most one active recognition job initially.

## Repository structure

```text
tinyasr-js/
  packages/
    core/src/
      index.ts
      engine.ts
      types.ts
      errors.ts
      audio/{capture,decode,resample}.ts
      audio/pcm.worklet.ts
      worker/{client,protocol,inference.worker}.ts
      models/{manifest,download,cache}.ts
      wasm/adapter.ts
      export/{srt,vtt}.ts
    react/src/{index,useTinyASR}.ts
  crates/wasm-bridge/       # only if upstream bindings need extension
  vendor/tinyasr/           # pinned upstream submodule
  apps/playground/          # Vite + React
  apps/docs/                # VitePress
  examples/{vanilla,react,nextjs}/
  scripts/{build-wasm,generate-manifest,verify-assets}.mjs
  tests/{fixtures,integration,e2e,benchmarks}/
  .github/workflows/{ci,release,deploy}.yml
  pnpm-workspace.yaml
  package.json
  LICENSE
  THIRD_PARTY_NOTICES.md
  CONTRIBUTING.md
  SECURITY.md
  README.md
```

Use pnpm workspaces, TypeScript strict mode, Vite, Vitest, Playwright, ESLint, Prettier and Changesets. Publish ESM and declaration files first; add CJS only if demand justifies it. React 18+ as a peer dependency. No framework dependency in core.

## API contract

```ts
export type Status =
  'idle' | 'loading' | 'ready' | 'recording' | 'processing' | 'error' | 'disposed';
export interface Progress {
  phase: 'download' | 'verify' | 'initialize' | 'transcribe';
  loaded: number;
  total?: number;
}
export interface Word {
  text: string;
  start: number;
  end: number;
}
export interface Segment {
  id: string;
  text: string;
  start?: number;
  end?: number;
  words?: Word[];
}
export interface Transcript {
  text: string;
  language: string;
  duration: number;
  segments: Segment[];
}
export interface PCM {
  samples: Float32Array;
  sampleRate: number;
}
export interface Options {
  language: string;
  manifestUrl?: string;
  wasmUrl?: string;
  cache?: boolean;
  signal?: AbortSignal;
  onProgress?: (p: Progress) => void;
}
export interface StreamOptions {
  onPartial?: (segment: Segment) => void;
  onFinal?: (segment: Segment) => void;
  onError?: (error: Error) => void;
  signal?: AbortSignal;
}
export interface Session {
  stop(): Promise<Transcript>;
  cancel(): Promise<void>;
}
export interface TinyASR {
  transcribe(
    input: Blob | AudioBuffer | PCM,
    options?: { signal?: AbortSignal },
  ): Promise<Transcript>;
  startMicrophone(options?: StreamOptions): Promise<Session>;
  dispose(): Promise<void>;
}
export declare function createTinyASR(options: Options): Promise<TinyASR>;
```

All timestamps are seconds relative to input start. Duration is decoded audio duration, not elapsed inference time. Never fabricate word timestamps or confidence. Omit unsupported optional fields. Partial events replace the current draft; final events append exactly once. Stop flushes the recognizer and returns all finalized text. Cancel discards unfinished work. Dispose is idempotent and terminal. Reject overlapping jobs with BUSY. Use a fresh engine to switch language in MVP.

Additional exports: `getCapabilities()`, `listModels()`, `clearModelCache()`, and later `toSRT()` / `toVTT()`. Subtitle exporters require valid segment timestamps; reject missing timestamps rather than inventing them.

## Implementation guide

### 1. Upstream integration spike

Clone and pin upstream. Inspect Cargo.toml, web build scripts, worker code, headers and model files. Reproduce the upstream browser demo locally. Document exact toolchain, build flags, asset names, sample rate, model loading format, streaming calls, finalization and ownership rules. Test one English and one Persian fixture before building the SDK.

Reuse upstream browser bindings where practical. Otherwise implement a minimal Rust bridge with a stable adapter boundary: initialize, load model, create session, push PCM, read results, finish, reset and free. These are conceptual adapter methods, not asserted upstream exports. Validate pointers, lengths and UTF-8 conversion. Copy results before WASM memory grows; free all handles on success and failure. Do not expose raw pointers publicly.

### 2. WASM distribution

Build reproducibly from pinned Rust toolchain and upstream revision. Start with single-threaded WASM and feature-detect SIMD requirements. If upstream requires SIMD and the browser lacks it, return UNSUPPORTED_BROWSER unless a verified scalar build exists. Add threaded WASM only after baseline works; gate it on crossOriginIsolated and actual runtime support. Ship versioned WASM and worker assets with explicit URL overrides for bundlers and self-hosting. Test production builds, not just Vite dev mode.

### 3. Model manager

Generate a manifest from verified upstream artifacts; do not guess filenames or language mappings. Model IDs may cover multiple languages or script variants. Include schema version, upstream commit, engine ABI, model ID, language tags, URL, byte length, SHA-256, compression and license. Use HTTPS, immutable versioned URLs and an allowlisted default origin. Download on explicit load, report bytes, verify hash before use, and reject incompatible ABI. Verify the correct compressed or uncompressed representation consistently; avoid double decompression by HTTP content encoding.

Use Cache Storage for binary assets and IndexedDB for metadata. Key by engine ABI and model digest. Deduplicate concurrent downloads, handle quota errors by continuing in memory, and never cache incomplete assets. Provide cache inspection and removal. Offline operation requires the app, worker, WASM and selected model to have been cached previously. The playground service worker should precache the app shell and versioned runtime assets, not every model.

### 4. Audio pipeline

Use getUserMedia on HTTPS or localhost. Request audio only. Capture PCM via AudioWorklet; avoid MediaRecorder for live inference because encoded chunks require decoding. Read actual AudioContext sample rate. Downmix channels and resample to the verified engine rate (commonly 16 kHz, but confirm upstream). Use a stateful anti-aliasing resampler that preserves phase across chunks. Normalize Float32 PCM and reject invalid samples. Batch approximately 20–100 ms of audio initially, tune empirically. Transfer owned ArrayBuffers instead of copying large buffers repeatedly.

File path: validate size, decode with decodeAudioData, downmix, resample, then feed bounded chunks. Browser codec support varies; start with WAV and tested MP3/Opus containers. decodeAudioData loads the whole decoded file; enforce an initial configurable 10-minute / 50 MiB input limit and a decoded-memory budget. Add incremental decoding later. Never advertise universal video support.

For live capture, maintain a bounded queue (initial target 2 seconds); if inference cannot keep up, emit AUDIO_OVERRUN and stop safely rather than silently dropping speech. Disconnect nodes, stop every MediaStreamTrack and close owned AudioContext on stop/cancel/error. Handle permission resolution after cancellation by immediately stopping returned tracks.

### 5. Worker protocol

Use discriminated unions and protocol version 1. Every request has requestId; recognition messages also have sessionId. Commands: INIT, TRANSCRIBE, START, AUDIO, STOP, CANCEL, DISPOSE. Events: READY, PROGRESS, PARTIAL, FINAL, RESULT, ERROR, ACK. Reject stale session messages. ACK audio chunks to implement backpressure. Resolve pending promises on terminal result; reject all on worker crash. Add initialization timeout and cancellation timeout. If synchronous WASM prevents cooperative cancellation, terminate worker, invalidate engine and require reload. Test stop while audio is queued and dispose during initialization.

### 6. React integration

Use a ref for engine/session and state or useSyncExternalStore for snapshots. Instantiate only on load or start, never during render. Protect against stale async results using a generation token. Handle React StrictMode mount/unmount cycles. On unmount cancel work and dispose owned engine. Expose status, progress, text, partial, segments, error, load, start, stop, cancel, transcribe and reset. Changing language disposes old resources and resets to idle. Throttle partial UI updates to a reasonable rate. Importing the package during SSR must not touch window, navigator or Worker.

## Playground specification

Build a responsive developer-first site with no login or backend.

- Header: project name, GitHub link, docs, theme toggle.
- Setup: language picker, model size, download progress, cache status, runtime capability indicator.
- Input tabs: microphone and audio file. Show explicit recording indicator, timer, waveform, stop/cancel and file validation.
- Output: editable final transcript, visually distinct partial text, RTL via dir=auto, copy and TXT/JSON export; SRT/VTT when timestamps exist.
- Diagnostics: model version, runtime type, processing duration, real-time factor, audio duration, cache hit and error details. Do not invent memory measurements.
- Code panel: vanilla JS and React examples reflecting selected language, copy button.
- Privacy: explain initial asset downloads and local inference; no analytics by default.

UI states: unsupported, idle, downloading, initializing, ready, requesting permission, recording, processing, complete, cancelled and error. Disable conflicting actions. Use accessible labels, keyboard navigation, reduced motion and responsive layout. Do not persist audio/transcripts unless user opts in.

## Error handling

| Code                   | Recovery                                       |
| ---------------------- | ---------------------------------------------- |
| UNSUPPORTED_BROWSER    | Explain missing capability                     |
| MODEL_DOWNLOAD_FAILED  | Retry or select cached model                   |
| MODEL_INTEGRITY_FAILED | Remove invalid asset and retry                 |
| MODEL_INCOMPATIBLE     | Update matching runtime/model                  |
| MIC_PERMISSION_DENIED  | Explain browser permission settings            |
| MIC_UNAVAILABLE        | Select input or upload file                    |
| AUDIO_DECODE_FAILED    | Try supported audio format                     |
| AUDIO_TOO_LARGE        | Use smaller input                              |
| AUDIO_OVERRUN          | Stop and retry on faster device                |
| BUSY                   | Finish/cancel current session                  |
| ABORTED                | Return to ready or reload if worker terminated |
| WORKER_FAILED          | Reinitialize engine                            |
| DISPOSED               | Create new instance                            |

Expose a typed TinyASRError with code, message, recoverable and optional cause. Never log audio or transcript contents by default.

## Browser and deployment requirements

Target current Chromium, Firefox and Safari on desktop and mobile; support claims depend on passing tests. Feature-detect WebAssembly, Worker, AudioContext, AudioWorklet and microphone APIs separately. File mode can work without microphone permission. Provide useful unsupported states for missing capabilities.

Deploy static playground/docs to GitHub Pages or another static host. Configure base paths and worker asset URLs. Serve WASM as application/wasm. Model host must permit CORS. For threaded builds use COOP: same-origin and COEP: require-corp (or verified credentialless configuration) with compatible resource headers. GitHub Pages does not offer arbitrary response-header configuration; default to single-thread mode there. Document CSP for worker-src, connect-src and WASM compilation, using narrow permissions. Never require disabling browser security.

## Development setup (commands to implement)

Prerequisites: Git, Node.js 22+, pnpm 10+, pinned Rust toolchain and upstream-required WASM tools.

```sh
git clone --recurse-submodules <your-repository-url>
cd tinyasr-js
corepack enable
pnpm install
pnpm wasm:build
pnpm models:manifest
pnpm dev
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
```

Define root scripts for each command. wasm:build invokes the verified upstream build or bridge; models:manifest generates checksummed metadata; dev starts playground; build produces packages and static apps. Commit lockfile, toolchain file and upstream revision. Keep large model binaries outside npm packages. Provide a small licensed fixture for tests.

## Testing and quality gates

- Unit: resampler chunk continuity, downmix, manifest validation, cache keys, state transitions, protocol routing, timestamp formatting and typed errors.
- Integration: real WASM with pinned English and Persian fixtures, streaming finalization, repeated sessions, abort and corrupt model recovery.
- React: StrictMode, unmount during load, language switch, permission rejection, rapid clicks and SSR import.
- E2E: fresh model download, cache hit, offline reload, file transcription, fake microphone, export, worker crash and mobile viewport. Use Playwright Chromium/Firefox/WebKit; supplement with actual Safari/iOS and Android testing.
- Privacy: intercept network requests and verify no audio or transcript leaves device. Only expected static asset requests permitted.
- Accessibility: keyboard-only flow, screen reader labels, contrast and RTL rendering.
- Performance: measure cold/warm initialization, download bytes, real-time factor (processing seconds / audio seconds), first partial latency, peak memory where measurable, main-thread long tasks and WER/CER on licensed fixtures. Record device/browser/model versions. Initial targets: RTF below 1 on a named reference desktop, no inference-driven main-thread long tasks, and no active microphone tracks after stop. Treat targets as unverified until measured.

## CI and release

On pull requests run lint, typecheck, unit tests, WASM build, asset integrity checks, package build and E2E smoke tests. Cache toolchains by lockfile and upstream revision. Run broader browser/model benchmarks nightly or manually. Use Changesets for semantic versions and changelog. Publish only after CI passes; use npm trusted publishing where available. Test packed tarballs in clean consumer apps, including Next.js client components. Deploy playground from tagged builds and keep model/WASM compatibility manifest versioned. Include source maps as appropriate, licenses and notices in distribution.

## Milestones / implementation checklist

- [ ] M0: pin upstream, reproduce browser demo, verify model ABI and Persian fixture.
- [ ] M1: scaffold monorepo, build WASM, implement adapter and file transcription; acceptance: real fixture produces text in a worker.
- [ ] M2: model manifest, download/cache, typed errors and cancellation; acceptance: warm offline run succeeds and corrupt cache recovers.
- [ ] M3: microphone/worklet/resampler, partial/final events; acceptance: stop flushes text and releases microphone.
- [ ] M4: React hook and vanilla/React/SSR examples; acceptance: StrictMode and unmount tests pass.
- [ ] M5: playground, documentation, accessibility and diagnostics; acceptance: clean static deployment works with English and Persian.
- [ ] M6: cross-browser testing, security review, benchmark report and npm prerelease; acceptance: clean install works without private credentials.
- [ ] M7: verified timestamps, subtitles, second pass, language identification and expanded catalog.

Do not begin with UI mock transcription. Complete M0/M1 with actual engine output before adding product features. Mock adapters are allowed only in isolated tests and must be clearly labeled.

## Security and privacy

No audio upload, remote inference, telemetry or transcript storage by default. Initial model downloads expose ordinary network metadata to the asset host; self-hosting is supported. Use explicit microphone consent and visible recording state. Render transcript as text, not raw HTML. Validate model manifests and bound input allocations. Pin dependencies and audit supply chain. Report vulnerabilities privately through a configured repository security advisory; never include private recordings in public issues.

## Contributing

Open an issue for major changes. Use focused pull requests, tests for behavior changes, and Changesets for public API changes. Include reproducible browser/device/model information in bug reports. Use public-domain, appropriately licensed or consented audio fixtures only. Maintain a code of conduct and contribution guide before public launch.

## License and attribution

Proposed SDK license: Apache-2.0, matching upstream. Upstream TinyASR identifies its source and model files as Apache-2.0 and credits Silero VAD (MIT) and training data sources. Preserve required license texts, notices and modification statements; verify the exact pinned revision and any additional distributed assets before release. This is an independent wrapper, not an official Telegram product. Avoid implying endorsement or using Telegram branding without permission.

## Definition of done for v0.1

A developer can install the published SDK, load a verified English or Persian model, transcribe a supported file or microphone stream locally, receive typed results, cancel safely, and integrate the React hook using documented examples. The static playground works with real WASM, the selected model can be reused offline after caching, tests and reproducible build instructions pass, and licensing/privacy disclosures are included. Until these gates pass, mark the project experimental.
