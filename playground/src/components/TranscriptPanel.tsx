import { useState } from 'react';
import { toSRT, toVTT } from 'tinyasr-react';
import type { Transcript } from 'tinyasr-react';
import type { UseTinyASR } from 'tinyasr-react/react';

function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function CopyButton({ text }: { text: string }) {
  const [label, setLabel] = useState('Copy text');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setLabel('Copied');
    } catch {
      setLabel('Copying was blocked');
    }
    setTimeout(() => setLabel('Copy text'), 2_000);
  };
  return (
    <button type="button" onClick={() => void copy()}>
      <span aria-live="polite">{label}</span>
    </button>
  );
}

/** Every new recognition clears the old transcript first, so edits never carry over. */
function Result({ transcript }: { transcript: Transcript }) {
  const [text, setText] = useState(transcript.text);
  if (!transcript.text) {
    return <p className="placeholder">No speech was found in this audio.</p>;
  }
  return (
    <>
      <textarea
        aria-label="Transcript, editable"
        dir="auto"
        lang={transcript.language}
        // Some browsers and extensions check spelling on their servers.
        spellCheck={false}
        autoCorrect="off"
        data-gramm="false"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="actions">
        <CopyButton text={text} />
        <button type="button" onClick={() => download('transcript.txt', text, 'text/plain')}>
          TXT
        </button>
        <button
          type="button"
          onClick={() => download('transcript.srt', toSRT(transcript), 'text/plain')}
        >
          SRT
        </button>
        <button
          type="button"
          onClick={() => download('transcript.vtt', toVTT(transcript), 'text/vtt')}
        >
          VTT
        </button>
        <button
          type="button"
          onClick={() =>
            download('transcript.json', JSON.stringify(transcript, null, 2), 'application/json')
          }
        >
          JSON
        </button>
      </div>
      {text !== transcript.text && (
        <p className="hint">
          Your edits are in the copied text and TXT. Subtitles and JSON keep the original.
        </p>
      )}
    </>
  );
}

function Live({ asr }: { asr: UseTinyASR }) {
  if (!asr.text && !asr.partial) {
    return (
      <p className="placeholder">
        {asr.status === 'recording'
          ? 'Listening. Start speaking.'
          : 'Your transcript appears here.'}
      </p>
    );
  }
  return (
    <p className="live" dir="auto">
      <span aria-live="polite">{asr.text}</span> <span className="draft">{asr.partial}</span>
    </p>
  );
}

export function TranscriptPanel({ asr }: { asr: UseTinyASR }) {
  return (
    <section aria-labelledby="transcript" className="transcript">
      <h2 id="transcript">Transcript</h2>
      {asr.error && (
        <p className="notice notice-error" role="alert">
          {asr.error.message}. <code>{asr.error.code}</code>
        </p>
      )}
      {asr.transcript ? <Result transcript={asr.transcript} /> : <Live asr={asr} />}
    </section>
  );
}
