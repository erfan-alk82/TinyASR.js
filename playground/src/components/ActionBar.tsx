import { useEffect, useRef, useState } from 'react';
import { formatClock } from '../format';
import type { Tape } from '../lib/sound';
import type { Workbench } from '../useWorkbench';
import { FileIcon, MicrophoneIcon, StopIcon } from './icons';

interface Props {
  bench: Workbench;
  canRecord: boolean;
  isSupported: boolean;
  isAutomatic: boolean;
}

const SILENT_PEAK = 0.004;
const PATIENCE_SECONDS = 4;

function RecordingStatus({ tape }: { tape: Tape | undefined }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 250);
    return () => clearInterval(timer);
  }, []);
  const seconds = tape?.seconds ?? 0;
  const isSilent = seconds > PATIENCE_SECONDS && (tape?.peak ?? 0) < SILENT_PEAK;
  return (
    <>
      <span className="clock">{formatClock(seconds)}</span>
      <span role="status">
        {isSilent
          ? 'Nothing heard yet. Is the right microphone chosen, and not muted?'
          : 'The microphone is on.'}
      </span>
    </>
  );
}

function FileButton({ isDisabled, onFile }: { isDisabled: boolean; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" disabled={isDisabled} onClick={() => input.current?.click()}>
        <FileIcon />
        Open a file
      </button>
      <input
        ref={input}
        type="file"
        accept="audio/*,video/*"
        hidden
        disabled={isDisabled}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Choosing the same file again should work too.
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
    </>
  );
}

/** Always in the same place, with the one or two things that can be done now. */
export function ActionBar({ bench, canRecord, isSupported, isAutomatic }: Props) {
  const { activity, isBusy, tape } = bench;
  const bar = useRef<HTMLDivElement>(null);
  // Its other buttons come and go. The first one stays, so the keyboard keeps its place there.
  const focusFirst = () => bar.current?.querySelector('button')?.focus();
  const cancel = () => {
    bench.cancel();
    focusFirst();
  };
  if (activity.kind === 'recording') {
    return (
      <div className="actions" ref={bar}>
        <button type="button" className="record" onClick={() => void bench.finish()}>
          <StopIcon />
          Stop and finish
        </button>
        <button type="button" onClick={cancel}>
          Discard
        </button>
        <RecordingStatus tape={tape} />
      </div>
    );
  }
  if (isBusy) {
    return (
      <div className="actions" ref={bar}>
        {/* Keeps its place, so that a double click on it does not cancel. */}
        <button type="button" className="record" aria-disabled="true">
          <MicrophoneIcon />
          Start recording
        </button>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
      </div>
    );
  }
  const limit = !canRecord
    ? 'This browser or page cannot use a microphone. Files still work.'
    : isAutomatic
      ? 'Choose a language to record. Files can tell theirs.'
      : undefined;
  return (
    <div className="actions" ref={bar}>
      <button
        type="button"
        className="record"
        disabled={!isSupported || !canRecord || isAutomatic}
        onClick={() => void bench.record()}
      >
        <MicrophoneIcon />
        Start recording
      </button>
      <FileButton
        isDisabled={!isSupported}
        onFile={(file) => {
          focusFirst();
          void bench.openFile(file, file.name);
        }}
      />
      {limit ? (
        <span className="quiet-text">{limit}</span>
      ) : (
        <span className="quiet-text drop-hint">
          Or drop a file anywhere on this page, up to 10 minutes.
        </span>
      )}
    </div>
  );
}
