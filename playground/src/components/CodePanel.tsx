import { useState } from 'react';

const optionsFor = (language: string, modelId?: string) =>
  `{ language: '${language}'${modelId ? `, model: '${modelId}'` : ''} }`;

const SNIPPETS = {
  JavaScript: (options: string) => `import { createTinyASR } from 'tinyasr-react';

const asr = await createTinyASR(${options});
const { text } = await asr.transcribe(file);
await asr.dispose();`,
  React: (options: string) => `import { useTinyASR } from 'tinyasr-react/react';

export function Dictation() {
  const asr = useTinyASR(${options});
  const isRecording = asr.status === 'recording';
  return (
    <button onClick={() => (isRecording ? asr.stop() : asr.start())}>
      {isRecording ? 'Stop' : 'Record'}: {asr.text} {asr.partial}
    </button>
  );
}`,
};
type Snippet = keyof typeof SNIPPETS;

export function CodePanel({
  language,
  modelId,
}: {
  language: string;
  modelId: string | undefined;
}) {
  const [kind, setKind] = useState<Snippet>('JavaScript');
  const code = SNIPPETS[kind](optionsFor(language, modelId));
  return (
    <section aria-labelledby="code" className="code">
      <h2 id="code">Use it in your code</h2>
      <div className="actions">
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
        <button
          type="button"
          className="quiet"
          onClick={() => void navigator.clipboard.writeText(code).catch(() => undefined)}
        >
          Copy code
        </button>
      </div>
      <pre tabIndex={0} aria-label={`${kind} example`}>
        <code>{code}</code>
      </pre>
    </section>
  );
}
