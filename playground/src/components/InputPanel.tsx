import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { UseTinyASR } from 'tinyasr-react/react';
import { formatClock } from '../format';
import { LevelMeter } from './LevelMeter';
import type { LevelMeterHandle } from './LevelMeter';

interface Props {
  asr: UseTinyASR;
  canRecord: boolean;
  disabled: boolean;
  onFile: (file: File) => void;
  onRecord: () => void;
}

const TABS = [
  { id: 'microphone', label: 'Microphone' },
  { id: 'file', label: 'Audio file' },
] as const;
type Tab = (typeof TABS)[number]['id'];

function Timer() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(() => setSeconds((Date.now() - startedAt) / 1_000), 250);
    return () => clearInterval(timer);
  }, []);
  return <span className="timer">{formatClock(seconds)}</span>;
}

function Microphone({ asr, canRecord, disabled, onRecord }: Omit<Props, 'onFile'>) {
  const meter = useRef<LevelMeterHandle>(null);
  const isRecording = asr.status === 'recording';
  // With an engine loaded, "loading" means the browser is asking for permission.
  const isAsking = asr.status === 'loading' && asr.info !== undefined;
  if (!canRecord)
    return <p className="hint">This browser or page cannot use a microphone. Files still work.</p>;

  const start = () => {
    onRecord();
    void asr.start({ onLevel: (level) => meter.current?.push(level) });
  };
  return (
    <>
      <div className="record-row">
        {isRecording ? (
          <button type="button" className="record is-recording" onClick={() => void asr.stop()}>
            Stop and finish
          </button>
        ) : (
          <button
            type="button"
            className="record"
            disabled={disabled || ['loading', 'processing'].includes(asr.status)}
            onClick={start}
          >
            Start recording
          </button>
        )}
        {(isRecording || isAsking) && (
          <button type="button" className="quiet" onClick={() => void asr.cancel()}>
            Discard
          </button>
        )}
        {isRecording && <Timer />}
      </div>
      {isRecording && <LevelMeter ref={meter} />}
      <p className="hint" role="status">
        {isAsking && 'Allow the microphone in your browser to continue.'}
        {isRecording && 'Recording. The microphone is on.'}
      </p>
    </>
  );
}

function AudioFile({ disabled, asr, onFile }: Pick<Props, 'asr' | 'disabled' | 'onFile'>) {
  const isBusy = ['loading', 'recording', 'processing'].includes(asr.status);
  return (
    <label className="field">
      <span>Audio file, up to 10 minutes and 50 MB</span>
      <input
        type="file"
        accept="audio/*"
        disabled={disabled || isBusy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Choosing the same file again should work too.
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

export function InputPanel(props: Props) {
  const { asr } = props;
  const [tab, setTab] = useState<Tab>('microphone');
  const isLocked = asr.status === 'recording' || asr.status === 'processing';

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || isLocked) return;
    const next = tab === 'microphone' ? 'file' : 'microphone';
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  const seconds = asr.progress?.phase === 'transcribe' ? asr.progress : undefined;

  return (
    <section aria-labelledby="input" className="panel">
      <h2 id="input">Audio</h2>
      <div role="tablist" aria-labelledby="input" className="tabs" onKeyDown={onKeyDown}>
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls="input-panel"
            tabIndex={tab === id ? 0 : -1}
            disabled={isLocked && tab !== id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="input-panel" aria-labelledby={`tab-${tab}`}>
        {tab === 'microphone' ? <Microphone {...props} /> : <AudioFile {...props} />}
        {asr.status === 'processing' && (
          <div className="progress">
            <progress
              aria-label="Recognition"
              {...(seconds && { value: seconds.loaded, max: seconds.total })}
            />
            <span>
              {seconds?.total
                ? `Recognized ${formatClock(seconds.loaded)} of ${formatClock(seconds.total)}`
                : 'Finishing the last words'}
            </span>
            <button type="button" className="quiet" onClick={() => void asr.cancel()}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
