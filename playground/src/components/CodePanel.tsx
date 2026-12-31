import { useState } from 'react';
import type { Choice } from '../useWorkbench';
import { CopyButton } from './CopyButton';

const INSTALL = 'npm install tinyasr-react';

const optionsFor = ({ language, model }: Choice) =>
  `{ language: '${language}'${model ? `, model: '${model}'` : ''} }`;

const SNIPPETS = {
  JavaScript: (choice: Choice) =>
    choice.isAutomatic
      ? `import { createTinyASR, detectLanguage } from 'tinyasr-react';

const { language } = (await detectLanguage(file)) ?? { language: 'en' };
const asr = await createTinyASR({ language });
const { text } = await asr.transcribe(file, {
  onSegment: (segment) => console.log(segment.text),
});`
      : `import { createTinyASR } from 'tinyasr-react';

const asr = await createTinyASR(${optionsFor(choice)});
const { text } = await asr.transcribe(file, {
  onSegment: (segment) => console.log(segment.text),
});`,
  React: (choice: Choice) => `import { useTinyASR } from 'tinyasr-react/react';

export function Dictation() {
  const asr = useTinyASR(${optionsFor(choice)});
  const isRecording = asr.status === 'recording';
  return (
    <button onClick={() => (isRecording ? asr.stop() : asr.start())}>
      {isRecording ? 'Stop' : 'Record'}: {asr.text} {asr.partial}
    </button>
  );
}`,
};
type Snippet = keyof typeof SNIPPETS;

export function CodePanel({ choice }: { choice: Choice }) {
  const [kind, setKind] = useState<Snippet>('JavaScript');
  const code = SNIPPETS[kind](choice);
  return (
    <section aria-labelledby="code" className="code">
      <h2 id="code">Use it in your own page</h2>
      <div className="install">
        <code>{INSTALL}</code>
        <CopyButton text={INSTALL} label="Copy" />
      </div>
      <div className="snippet-bar">
        <div role="group" aria-label="Example for">
          {(Object.keys(SNIPPETS) as Snippet[]).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={kind === name}
              onClick={() => setKind(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <CopyButton text={code} label="Copy code" />
      </div>
      <pre tabIndex={0} aria-label={`${kind} example`}>
        <code>{code}</code>
      </pre>
    </section>
  );
}
