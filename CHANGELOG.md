# Changelog

This file follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Before 1.0, minor versions may change the API.

## [Unreleased]

### Added

- `createTinyASR`: local recognition of files, `AudioBuffer`s, PCM samples and the microphone, in a worker.
- 38 models for 75 languages and their variants, pinned to one upstream revision.
- Verified and cached model loading with progress and cancellation.
- Word timestamps, and `toSRT` and `toVTT`.
- The React hook `useTinyASR`.
- `getCapabilities`, `listModels` and `clearModelCache`.
- A playground that works offline, and examples for plain JavaScript, React and Next.js.
