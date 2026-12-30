# Contributing

Thank you for helping. Reports about languages, browsers and devices are as useful as code.

By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md). Security problems do not belong in
public issues; see [SECURITY.md](SECURITY.md).

## Reporting a problem

Use the [issue forms](https://github.com/erfan-alk82/TinyASR.js/issues/new/choose). The most helpful facts are:

- browser, operating system and device
- the language, and `asr.info`
- the error `code` and message
- the smallest code that shows the problem

**Never attach a private recording.** Use audio you may publish, or describe it.

Poor recognition of a language usually comes from the model. Please check it in the
[upstream demo](https://dkaraush.github.io/tinyasr/web/) first. If the result is the same there, report it
[upstream](https://github.com/dkaraush/tinyasr/issues).

## Proposing a change

Open an issue before a large change or a new public API, so nobody works in vain. Small fixes can go straight
to a pull request.

## Set-up

You need Git and Node.js 22 or newer.

```sh
git clone https://github.com/erfan-alk82/TinyASR.js.git
cd TinyASR.js
npm install                       # also builds dist
npm --prefix playground install
npm run dev                       # the playground
```

The playground uses `dist`. After changing `src`, run `npm run build`.

| Command                    | Purpose                                                                  |
| -------------------------- | ------------------------------------------------------------------------ |
| `npm run build`            | Build the package                                                        |
| `npm run lint`             | ESLint and Prettier; `npm run format` fixes formatting                   |
| `npm run typecheck`        | TypeScript                                                               |
| `npm test`                 | Unit tests; `npm run test:coverage` checks the 80% threshold             |
| `npm run test:integration` | The real engine; downloads 32 MB once                                    |
| `npm run test:e2e`         | Browsers; run `npx playwright install` and `npm run build` first         |
| `npm run test:package`     | Install the packed package in an empty project                           |
| `npm run wasm:verify`      | Check the engine binaries against their checksums                        |
| `npm run wasm:build`       | Build the engine from its source; needs Rust. Add `-- --test` to test it |
| `npm run models:manifest`  | Regenerate the model list and its documentation                          |

[Architecture](docs/architecture.md) explains the structure and the reasons behind it.

## Pull requests

- Keep each one to a single topic.
- Add a test for changed behavior. For a bug, write the failing test first.
- Fake engines and microphones are fine in unit tests; name them as such. Recognition itself is tested only
  with the real engine.
- Update the documentation and the `Unreleased` part of [CHANGELOG.md](CHANGELOG.md) when users notice the
  change.
- Name commits like `fix: release the microphone after an overrun`, following
  [Conventional Commits](https://www.conventionalcommits.org/).
- CI must pass.

Audio added to the repository must be in the public domain, openly licensed or recorded with consent. Note its
source and license in [`tests/fixtures/README.md`](tests/fixtures/README.md).

## Updating the engine

1. Change `commit`, the checksums and `engineAbi` in `vendor/tinyasr/upstream.json`, and copy the two
   binaries from upstream's `web` folder.
2. Set `ENGINE_ABI` in `src/models/manifest.ts`, and `models.revision` if the models changed.
3. Run `npm run models:manifest`, then every test suite.
4. Update [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Releasing

1. Set the version with `npm version <version> --no-git-tag-version`, and update `CHANGELOG.md` and the
   install link in `README.md` and `examples/README.md`.
2. Merge to `main` and wait for CI.
3. Run `npm run build` and `npm pack`, create a GitHub release with the tag `v<version>`, and attach the
   `.tgz` file.
4. Publish that same file: `npm publish tinyasr-js-<version>.tgz`.

## License of contributions

Contributions are accepted under [Apache-2.0](LICENSE), as section 5 of the license describes. There is no
separate agreement to sign.
