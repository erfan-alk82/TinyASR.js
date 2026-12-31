# Languages and models

One engine recognizes one language, which you choose. Pass a code from the table:

```ts
await createTinyASR({ language: 'uz-Cyrl' });
```

Codes are matched without regard to case. A plain code finds the first variant of its language: `uz`
means `uz-Latn` and `zh` means `zh-Hans`. For Kurdish, name the variant you want: `ku-Kurmanji` or
`ku-Sorani`.

## Models

A code in **bold** is the default model for that language. Every model also needs the shared voice
detector, a 1.9 MB download.

If you do not know the language of a recording, [`detectLanguage`](api.md#detectlanguageinput-options) finds it
with a separate 3.9 MB model.

<!-- models:start -->

| Model id            | Language codes                                                                                                                           | Download |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `am`                | **am**                                                                                                                                   | 36.7 MB  |
| `ar`                | **ar**, **ar-EG**, **ar-Levantine**, **ar-Gulf**, **ar-IQ**, **ar-MA**, **ar-DZ**, **ar-TN**, **ar-LY**, **ar-SD**, **ar-YE**, **ar-MR** | 31.3 MB  |
| `be`                | **be**                                                                                                                                   | 36.8 MB  |
| `bg-sr-hr-bs-sl-mk` | **bg**, **sr**, **sr_latn**, **hr**, **bs**, **sl**, **mk**                                                                              | 36.8 MB  |
| `bn`                | **bn**                                                                                                                                   | 35.8 MB  |
| `el`                | **el**                                                                                                                                   | 35.8 MB  |
| `en-es-it-pt`       | en, **es**, **it**, **pt**                                                                                                               | 32.2 MB  |
| `en-fa`             | en, fa                                                                                                                                   | 30.1 MB  |
| `en-km`             | en, **km**                                                                                                                               | 30.1 MB  |
| `en-ru-uk`          | **en**, **ru**, **uk**                                                                                                                   | 33.4 MB  |
| `fa`                | **fa**                                                                                                                                   | 35.8 MB  |
| `fr-de`             | **fr**, **de**                                                                                                                           | 32.3 MB  |
| `gu-bn-pa-si-or-as` | **gu**, bn, **pa**, **si**, **or**, **as**                                                                                               | 38.3 MB  |
| `he`                | **he**                                                                                                                                   | 37.8 MB  |
| `hi-mr-ur`          | **hi**, **hi-Deva**, **mr**, **mr-Deva**, **ur**                                                                                         | 31.8 MB  |
| `hu-fi-et`          | **hu**, **fi**, **et**                                                                                                                   | 37.8 MB  |
| `id-ms`             | **id**, **ms**                                                                                                                           | 31.3 MB  |
| `ja`                | **ja**, **ja-Hira**, **ja-Kana**                                                                                                         | 38.8 MB  |
| `ka-hy`             | **ka**, **hy**                                                                                                                           | 36.8 MB  |
| `kk-ky`             | **kk**, **ky**                                                                                                                           | 37.8 MB  |
| `ko`                | **ko**                                                                                                                                   | 37.8 MB  |
| `ku`                | **ku-Kurmanji**, **ku-Sorani**                                                                                                           | 36.8 MB  |
| `lt-lv`             | **lt**, **lv**                                                                                                                           | 36.8 MB  |
| `mn`                | **mn**                                                                                                                                   | 36.7 MB  |
| `my`                | **my**                                                                                                                                   | 35.8 MB  |
| `nl-sv-no-da-is-af` | **nl**, **sv**, **no-Bokmål**, **no-Nynorsk**, **da**, **is**, **af**                                                                    | 38.3 MB  |
| `pl-cs-sk`          | **pl**, **cs**, **sk**                                                                                                                   | 31.8 MB  |
| `ro-sq`             | **ro**, **sq**                                                                                                                           | 36.8 MB  |
| `ta-te-kn-ml`       | **ta**, **te**, **kn**, **ml**                                                                                                           | 38.7 MB  |
| `tg`                | **tg**                                                                                                                                   | 36.7 MB  |
| `th-lo`             | **th**, **lo**                                                                                                                           | 36.8 MB  |
| `tk`                | **tk**                                                                                                                                   | 36.8 MB  |
| `tr-az`             | **tr**, **az**                                                                                                                           | 31.3 MB  |
| `tt-ba`             | **tt**, **ba**                                                                                                                           | 37.8 MB  |
| `uz`                | en, **uz-Latn**, **uz-Latin-Russian**, **uz-Cyrl**                                                                                       | 34.2 MB  |
| `vi`                | **vi**                                                                                                                                   | 36.8 MB  |
| `yue`               | **yue**                                                                                                                                  | 39.7 MB  |
| `zh`                | **zh-Hans**, **zh-Hant**                                                                                                                 | 37.2 MB  |

<!-- models:end -->

`listModels()` returns this list in code, with the models already on the device marked.

## Choosing another model

Some languages are in several models. The default is the one upstream publishes its benchmark for. Pick
another one with `model`:

```ts
await createTinyASR({ language: 'fa', model: 'en-fa' });
```

This is useful for an app with both English and Persian: `en-fa` serves both languages with a single
download. Without `model`, each language would download its own.

## Accuracy

Upstream measures word error rates of 7.8% for English and 5.5% for Persian on FLEURS, with their default
models. The [upstream benchmark](https://dkaraush.github.io/tinyasr/benchmark.html) covers all languages.
These are upstream's numbers; this project has not repeated them.

## Where the models come from

The models are published by the TinyASR authors on
[Hugging Face](https://huggingface.co/TelegramMessenger/TinyASR) under Apache-2.0. The package pins one
immutable revision and the SHA-256 digest of every file. A file that does not match is rejected.

23 of the models, and the voice detector, have an identical copy in the
[engine's repository](https://github.com/dkaraush/tinyasr) on GitHub, which is used when Hugging Face fails. The other
copies there were compressed separately and differ, so those models have one host.

`npm run models:manifest` regenerates the list: sizes and digests come from Hugging Face, the
language codes are read from the model files themselves, and the copies on GitHub are downloaded and compared.
