# Changelog

This file follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Before 1.0, minor versions may change the API.

## [Unreleased]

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

[Unreleased]: https://github.com/erfan-alk82/TinyASR.js/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/erfan-alk82/TinyASR.js/releases/tag/v0.2.0
[0.1.1]: https://github.com/erfan-alk82/TinyASR.js/releases/tag/v0.1.1
