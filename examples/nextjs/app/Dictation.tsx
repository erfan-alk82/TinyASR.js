'use client';

import { useTinyASR } from 'tinyasr-react/react';

const BUSY = ['loading', 'recording', 'processing'];

/** A dictation box: load, record, stop. Works in any React 18+ app. */
export function Dictation({ language = 'en' }: { language?: string }) {
  const asr = useTinyASR({ language });
  const isBusy = BUSY.includes(asr.status);
  const { progress } = asr;

  return (
    <section>
      {asr.status === 'recording' ? (
        <button onClick={() => void asr.stop()}>Stop</button>
      ) : (
        <button onClick={() => void asr.start()} disabled={isBusy}>
          Record
        </button>
      )}
      <button onClick={() => void asr.cancel()} disabled={!isBusy}>
        Cancel
      </button>
      {progress?.phase === 'download' && <progress value={progress.loaded} max={progress.total} />}
      <p dir="auto" aria-live="polite">
        {asr.text} <em>{asr.partial}</em>
      </p>
      {asr.error && <p role="alert">{asr.error.message}</p>}
    </section>
  );
}
