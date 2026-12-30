# Examples

| Folder               | Shows                                                                         |
| -------------------- | ----------------------------------------------------------------------------- |
| [`vanilla`](vanilla) | Files and microphone in plain JavaScript, without a bundler                   |
| [`react`](react)     | A dictation component with the hook                                           |
| [`nextjs`](nextjs)   | The same component in the Next.js App Router, with a server component as page |

The [playground](../playground) is a complete application: progress, waveform, subtitles, offline use
and a strict Content Security Policy.

## Run the vanilla example

From the repository root:

```sh
npm install
npx http-server -o /examples/vanilla/
```

`npm install` also builds `dist`, which the page imports. Any static server works, as long as it serves the
repository root.

## Use the React component

Install the package in your app, then copy [`react/Dictation.tsx`](react/Dictation.tsx):

```sh
npm install --allow-remote=root https://github.com/erfan-alk82/TinyASR.js/releases/download/v0.1.1/tinyasr-js-0.1.1.tgz
```

For Next.js, copy the files in [`nextjs/app`](nextjs/app). No configuration is needed.
