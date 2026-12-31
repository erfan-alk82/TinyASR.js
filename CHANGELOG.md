# Changelog

This file follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Before 1.0, minor versions may change the API.

## [Unreleased]

## [0.4.0] - 2026-12-31

### Added

- Interrupted downloads continue where they stopped, also after a reload, and are retried after 1, 3 and 8 seconds.
- 23 models and the voice detector have a second host, GitHub, for when Hugging Face fails. Manifests can list
  `mirrors` for all files or for one.
- `downloadModel` and `getDownloadSize`, to ask before a download and to prepare offline use.

### Changed

- When one of two files fails, the other download stops too.
- `clearModelCache` resolves to `false` instead of rejecting when the browser forbids storage.
- The package no longer declares a Node.js version. It runs in browsers, and builds with older versions work.
- Every release is checked with publint and Are the Types Wrong.

### Upgrading

- If your page has a Content Security Policy, add `https://raw.githubusercontent.com` to `connect-src`. Without it
  everything works, but only with the first host.
- `MODEL_DOWNLOAD_FAILED` arrives later than before, because the library tries again first.

## [0.3.0] - 2026-12-31

### Added

- `detectLanguage` tells which language is spoken in a recording. It needs a 4 MB model of its own.
- `transcribe` has `onSegment`, which reports finished sentences while the rest of a file is being recognized. The
  React hook fills `text` and `segments` in the same way.
- `startMicrophone` and the hook's `start` have `onAudio`, for drawing or keeping the recording.
- `decodeAudio` and `toWAV`, to use the same audio for recognition, waveforms and playback.
- Manifests can name a `languageDetector`. It is optional.

### Changed

- Converting audio to 16 kHz takes about a third of the time.
- The playground is new. Every word appears under its own sound and can be played, and recordings, language
  detection, earlier results and editing are in one place.

### Upgrading

- If you host `worker.js` yourself, replace it with the one from this version. An older one is refused.

## [0.2.0] - 2026-12-31

### Changed

- **Breaking:** the package is now called `tinyasr-react` and is on npm. Replace `tinyasr-js` with
  `tinyasr-react` in imports. The API is the same, and cached models are kept. The npm package `tinyasr-js`
  is another project.

## [0.1.1] - 2026-12-30

The first release, on GitHub only.

### Added

- `createTinyASR`: local recognition of files, `AudioBuffer`s, PCM samples and the microphone, in a worker.
- 38 models for 75 languages and their variants, pinned to one upstream revision.
- Verified and cached model loading with progress and cancellation.
- Word timestamps, and `toSRT` and `toVTT`.
- The React hook `useTinyASR`.
- `getCapabilities`, `listModels` and `clearModelCache`.
- A playground that works offline, and examples for plain JavaScript, React and Next.js.

[Unreleased]: https://github.com/erfan-alk82/TinyASR.js/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/erfan-alk82/TinyASR.js/releases/tag/v0.4.0
[0.3.0]: https://github.com/erfan-alk82/TinyASR.js/releases/tag/v0.3.0
[0.2.0]: https://github.com/erfan-alk82/TinyASR.js/releases/tag/v0.2.0
[0.1.1]: https://github.com/erfan-alk82/TinyASR.js/releases/tag/v0.1.1
