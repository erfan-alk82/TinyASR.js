import { useMemo } from 'react';
import { formatClock, formatMegabytes } from '../format';
import { directionOf, languageName } from '../lib/languages';
import { outline } from '../lib/sound';
import type { Activity, Workbench } from '../useWorkbench';
import { LiveWave } from './LiveWave';
import { SoundWords } from './SoundWords';

interface Step {
  /** Announced to screen readers, so it changes only with the step. */
  title: string;
  amount?: string;
  hint?: string;
  value?: number;
  max?: number;
}

function describeStep(activity: Activity, language: string): Step {
  const progress = 'progress' in activity ? activity.progress : undefined;
  const { loaded = 0, total = 0 } = progress ?? {};
  const isDownload = progress?.phase === 'download' && loaded < total;
  const download = {
    amount: `${formatMegabytes(loaded)} of ${formatMegabytes(total)}`,
    hint: 'Only the first time. It stays on this device for later.',
    value: loaded,
    max: total,
  };
  switch (activity.kind) {
    case 'opening':
      return { title: 'Opening the recording' };
    case 'detecting':
      return isDownload
        ? { title: 'Downloading the language detector', ...download }
        : { title: 'Listening for the language' };
    case 'loading':
      return isDownload
        ? { title: `Downloading ${languageName(language)}`, ...download }
        : { title: 'Starting the recognizer' };
    case 'asking':
      return { title: 'Allow the microphone in your browser to continue.' };
    case 'recognizing':
      return {
        title: 'Recognizing',
        ...(total && {
          amount: `${formatClock(loaded)} of ${formatClock(total)}`,
          value: loaded,
          max: total,
        }),
      };
    case 'finishing':
      return { title: 'Finishing the last words' };
    default:
      return { title: '' };
  }
}

/** The whole file, filled as far as it is recognized. */
function FileWave({ bench, language }: { bench: Workbench; language: string }) {
  const { file, activity } = bench;
  const shape = useMemo(() => file && outline(file.loudness, 0, file.duration, 240), [file]);
  if (!file || !shape) return null;
  const progress = activity.kind === 'recognizing' ? activity.progress : undefined;
  const played = progress?.total ? progress.loaded / progress.total : 0;
  return (
    <div
      className="scrubber still"
      dir={directionOf(language)}
      style={{ '--played': played } as React.CSSProperties}
    >
      {['rest', 'played'].map((part) => (
        <svg
          key={part}
          className={part}
          viewBox={`0 0 ${shape.width} 2`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d={shape.path} />
        </svg>
      ))}
    </div>
  );
}

/** What is happening now, with the words that have arrived. */
export function ProgressView({ bench, language }: { bench: Workbench; language: string }) {
  const { activity, speech, file, tape } = bench;
  const { title, amount, hint, ...position } = describeStep(activity, language);
  const isRecording = activity.kind === 'recording';
  const loudness = file?.loudness ?? tape;
  const isListening = isRecording && !speech.text && !speech.partial;
  return (
    <div className="stage-body">
      {!isRecording && (
        <div className="step">
          <div>
            <p role="status">{title}</p>
            {amount && <span className="clock">{amount}</span>}
          </div>
          {activity.kind !== 'asking' && <progress aria-label={title} {...position} />}
          {hint && <p className="quiet-text">{hint}</p>}
        </div>
      )}
      <FileWave bench={bench} language={language} />
      {isRecording && tape && (
        <LiveWave tape={tape} isRightToLeft={directionOf(language) === 'rtl'} />
      )}
      {isListening && <p className="lead">Listening. Start speaking.</p>}
      <div className="live" aria-live="polite" hidden={!speech.segments.length}>
        <SoundWords segments={speech.segments} language={language} loudness={loudness} />
      </div>
      {speech.partial && (
        <p className="draft" lang={language} dir={directionOf(language)}>
          {speech.partial}
        </p>
      )}
    </div>
  );
}
