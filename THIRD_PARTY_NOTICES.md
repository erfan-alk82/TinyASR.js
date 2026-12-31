# Third-party notices

TinyASR.js is licensed under [Apache-2.0](LICENSE). It includes or downloads the works below.

## Included in the package

### TinyASR engine

- Source: <https://github.com/dkaraush/tinyasr>, commit `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`
- License: Apache-2.0, a copy is in [`vendor/tinyasr/LICENSE`](vendor/tinyasr/LICENSE) and in the package
  as `dist/assets/LICENSE-tinyasr`
- Files: `tinyasr-simd.wasm` and `tinyasr-relaxed-simd.wasm`, also embedded in the JavaScript as base64
- Changes: none. The files were renamed from `web/tinyasr.wasm` and `web/tinyasr-relaxed.wasm`

## Downloaded by the user's browser

### TinyASR models

- Source: <https://huggingface.co/TelegramMessenger/TinyASR>, revision
  `0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239`
- License: Apache-2.0
- Upstream states that the models were trained primarily on
  [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) (ESPnet, CC BY 3.0), a collection of Creative
  Commons-licensed YouTube audio. See the dataset card for the attribution of its sources

### TinyLID language detection model

- Source: the same repository and revision as the TinyASR models, file `tinylid.bin.gz`
- License: Apache-2.0

### Silero VAD

- Source: <https://github.com/snakers4/silero-vad>, distributed with the TinyASR models as
  `silero_vad.onnx.gz`
- License: MIT, by the Silero Team

## In this repository and the playground only

### FLEURS speech recordings

- Source: <https://huggingface.co/datasets/google/fleurs> (Conneau et al., 2022)
- License: CC BY 4.0
- Files and changes: see [`tests/fixtures/README.md`](tests/fixtures/README.md). The playground plays them as
  examples

### Fonts of the playground

- [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) and
  [Vazirmatn](https://github.com/rastikerdar/vazirmatn), from the npm packages of
  [Fontsource](https://fontsource.org)
- License: SIL Open Font License 1.1

## No affiliation

TinyASR.js is an independent wrapper. Telegram, the TinyASR authors, Google and Silero have not endorsed it.
