import { useState } from 'react';
import { toSRT, toVTT } from 'tinyasr-react';
import { formatSeconds } from '../format';
import { saveFile, withoutExtension } from '../lib/files';
import { directionOf, languageName } from '../lib/languages';
import type { Result } from '../useWorkbench';
import { CopyButton } from './CopyButton';
import { PlayableWords } from './PlayableWords';

function describe({ name, transcript, seconds, language }: Result): string {
  const base = `${name}, ${formatSeconds(transcript.duration)} of ${languageName(language)}`;
  if (!seconds) return `${base}.`;
  const factor = transcript.duration / seconds;
  const pace = factor >= 1.1 ? `, ${factor.toFixed(1)} times faster than speech` : '';
  return `${base}, recognized in ${formatSeconds(seconds)}${pace}.`;
}

function Exports({ result }: { result: Result }) {
  const { transcript, text, audio } = result;
  const name = withoutExtension(result.name);
  return (
    <div className="exports">
      <CopyButton text={text} label="Copy text" className="strong" />
      <span id="download-as">Download as</span>
      <div role="group" aria-labelledby="download-as">
        <button type="button" onClick={() => saveFile(`${name}.txt`, text)}>
          Text
        </button>
        <button type="button" onClick={() => saveFile(`${name}.srt`, toSRT(transcript))}>
          SRT
        </button>
        <button
          type="button"
          onClick={() => saveFile(`${name}.vtt`, toVTT(transcript), 'text/vtt')}
        >
          VTT
        </button>
        <button
          type="button"
          onClick={() =>
            saveFile(`${name}.json`, JSON.stringify(transcript, null, 2), 'application/json')
          }
        >
          JSON
        </button>
        {audio && (
          <button type="button" onClick={() => saveFile(`${name}.wav`, audio)}>
            WAV
          </button>
        )}
      </div>
    </div>
  );
}

export function ResultView({ result, onEdit }: { result: Result; onEdit: (text: string) => void }) {
  const [isEditing, setIsEditing] = useState(false);
  const { transcript, language, loudness, audio, text } = result;
  if (!transcript.segments.length && !result.isInterrupted) {
    return (
      <div className="stage-body">
        <p className="lead">No speech was found in this audio.</p>
        <p className="quiet-text">
          Check that the right language is chosen and that the voice is louder than the background.
        </p>
      </div>
    );
  }
  return (
    <div className="stage-body">
      <div className="result-head">
        <p className="quiet-text">{describe(result)}</p>
        <button type="button" onClick={() => setIsEditing(!isEditing)}>
          {isEditing ? 'Back to the sound' : 'Edit text'}
        </button>
      </div>
      {isEditing ? (
        <textarea
          aria-label="Transcript"
          dir={directionOf(language)}
          lang={language}
          // Some browsers and extensions check spelling on their servers.
          spellCheck={false}
          autoCorrect="off"
          data-gramm="false"
          value={text}
          onChange={(event) => onEdit(event.target.value)}
        />
      ) : (
        <PlayableWords
          transcript={transcript}
          language={language}
          loudness={loudness}
          audio={audio}
        />
      )}
      {result.isInterrupted && (
        <p>Recognition stopped before the end. The recording itself is complete.</p>
      )}
      {!audio && (
        <p className="quiet-text">
          This recording is longer than 10 minutes, so it cannot be played.
        </p>
      )}
      {text !== transcript.text && (
        <p className="quiet-text">
          Your edits are in the copied text and the text file. Everything else keeps the recognized
          words.
        </p>
      )}
      <Exports result={result} />
    </div>
  );
}
