# Security policy

## Supported versions

Only the latest state of the `main` branch receives fixes while the project is experimental.

## Reporting a vulnerability

Please do not describe a vulnerability in a public issue.

Report it through GitHub: open the repository's **Security** tab and choose
[**Report a vulnerability**](https://github.com/erfan-alk82/TinyASR.js/security/advisories/new). If that
button is missing, open an issue that says only that you have a security report, without details, and a
maintainer will arrange a private channel.

Helpful content: the affected version or commit, the impact, steps to reproduce it, and a suggested fix if you
have one. Never include private recordings or transcripts.

This is a volunteer project. Expect a first answer within a week. You will be told what was found and when a fix
is published, and credited in the advisory unless you prefer otherwise.

## In scope

- Audio or transcripts leaving the device
- Bypassing model verification, or poisoning the model cache
- Code execution or memory problems through model files, manifests or audio
- The microphone staying on after a session ended
- Script injection in the playground or examples

Problems in the recognition engine itself belong to
[upstream TinyASR](https://github.com/dkaraush/tinyasr). Report them here too if this package is affected.

## What the library protects, and what it does not

- Model files are checked against pinned SHA-256 digests on every load, also from the cache.
- Manifests are validated, sizes are bounded, and remote URLs must use HTTPS.
- Audio is processed in memory. Audio and transcripts are neither stored nor logged.
- `manifestUrl`, `wasmUrl`, `workerUrl` and `workletUrl` are trusted. Never fill them from user input.
- Transcripts are untrusted text. Render them as text, not as HTML.
- The model host sees the user's IP address and which model is downloaded.
