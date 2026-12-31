import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { TinyASRError, decodeAudio, detectLanguage, toWAV } from 'tinyasr-react';
import type { DetectedLanguage, PCM, Progress, Transcript } from 'tinyasr-react';
import { useTinyASR } from 'tinyasr-react/react';
import type { UseTinyASR } from 'tinyasr-react/react';
import { ASSETS, MAX_SECONDS, MODEL_SOURCE } from './config';
import { describeProblem } from './lib/problems';
import type { Problem } from './lib/problems';
import { Tape, measureLoudness } from './lib/sound';
import type { Loudness } from './lib/sound';

const KEPT_RESULTS = 8;
/** Enough for this page's own recordings, which are WAV files at the microphone's sample rate. */
const MAX_RECORDING_BYTES = 250 * 1024 * 1024;

export interface Result {
  id: number;
  name: string;
  /** The language that was chosen, which can differ from the model's own code for it. */
  language: string;
  transcript: Transcript;
  loudness: Loudness;
  /** Missing when the recording was too long to keep. */
  audio: Blob | undefined;
  /** The transcript with the reader's changes. */
  text: string;
  /** Time spent recognizing a file. Live speech has none. */
  seconds: number | undefined;
  /** Recognition failed before the end, so the text is incomplete. */
  isInterrupted?: boolean;
}

type NewResult = Omit<Result, 'id' | 'text'>;

/** Newest first. */
interface History {
  results: readonly Result[];
  currentId: number;
}

function withResult({ results }: History, result: NewResult): History {
  const id = (results[0]?.id ?? 0) + 1;
  const added = { ...result, id, text: result.transcript.text };
  return { results: [added, ...results].slice(0, KEPT_RESULTS), currentId: id };
}

export interface OpenedFile {
  name: string;
  loudness: Loudness;
  duration: number;
}

export type Activity =
  | { kind: 'idle' }
  /** Before a model is needed. */
  | { kind: 'opening' }
  | { kind: 'detecting'; progress: Progress | undefined }
  | { kind: 'loading'; progress: Progress | undefined }
  | { kind: 'asking' }
  | { kind: 'recording' }
  | { kind: 'finishing' }
  | { kind: 'recognizing'; progress: Progress | undefined };

export interface Choice {
  language: string;
  model: string | undefined;
  /** Files tell their language themselves. */
  isAutomatic: boolean;
}

type FileStage = { kind: 'opening' } | { kind: 'detecting'; progress: Progress | undefined };

function describeActivity(speech: UseTinyASR, stage: FileStage | undefined, isFile: boolean) {
  const { status, progress, info } = speech;
  if (stage) return stage;
  if (status === 'recording') return { kind: 'recording' } as const;
  // With an engine loaded, "loading" means the browser is asking for permission.
  if (status === 'loading') {
    return info ? ({ kind: 'asking' } as const) : ({ kind: 'loading', progress } as const);
  }
  if (status !== 'processing') return { kind: 'idle' } as const;
  return isFile ? ({ kind: 'recognizing', progress } as const) : ({ kind: 'finishing' } as const);
}

/** Everything the page does with audio: open, detect, recognize, record, and keep the results. */
export function useWorkbench(choice: Choice, onDetected: (found: DetectedLanguage) => void) {
  const { language, model, isAutomatic } = choice;
  const speech = useTinyASR({ language, ...ASSETS, ...MODEL_SOURCE, ...(model && { model }) });
  const { load, transcribe, start, stop, cancel, error, text, segments } = speech;

  const [stage, setStage] = useState<FileStage>();
  const [file, setFile] = useState<OpenedFile>();
  const [tape, setTape] = useState<Tape>();
  const [problem, setProblem] = useState<Problem>();
  const [{ results, currentId }, setHistory] = useState<History>({ results: [], currentId: 0 });
  const job = useRef(new AbortController());

  const addResult = (result: NewResult) => setHistory((history) => withResult(history, result));

  // After a failure, such as an unplugged microphone, what was said so far must not be lost.
  const [seenError, setSeenError] = useState(error);
  if (error !== seenError) {
    setSeenError(error);
    if (error && tape?.seconds) {
      const pcm = tape.toPCM();
      addResult({
        name: 'Interrupted recording',
        language,
        transcript: { text, language, duration: tape.seconds, segments: [...segments] },
        loudness: tape,
        audio: pcm && toWAV(pcm),
        seconds: undefined,
        isInterrupted: true,
      });
      setTape(undefined);
    }
  }

  const recognize = async (pcm: PCM, opened: OpenedFile, spoken: string) => {
    // Load first, so that the measured time is recognition only.
    if (!(await load())) return;
    const startedAt = performance.now();
    const transcript = await transcribe(pcm);
    if (!transcript) return;
    const seconds = (performance.now() - startedAt) / 1_000;
    const { name, loudness } = opened;
    addResult({ name, loudness, language: spoken, transcript, audio: toWAV(pcm), seconds });
  };

  const detect = async (pcm: PCM, signal: AbortSignal): Promise<string> => {
    setStage({ kind: 'detecting', progress: undefined });
    const found = await detectLanguage(pcm, {
      ...MODEL_SOURCE,
      signal,
      onProgress: (progress) => setStage({ kind: 'detecting', progress }),
    });
    if (!found) throw new Error('Nobody seems to speak in this recording.');
    // At once, because recognition uses the language of the latest render.
    flushSync(() => onDetected(found));
    return found.language;
  };

  const openFile = async (blob: Blob, name: string) => {
    job.current.abort();
    const { signal } = (job.current = new AbortController());
    setProblem(undefined);
    setTape(undefined);
    setFile(undefined);
    setStage({ kind: 'opening' });
    try {
      const limits = {
        maxDurationSeconds: MAX_SECONDS,
        ...(!(blob instanceof File) && { maxFileBytes: MAX_RECORDING_BYTES }),
      };
      const pcm = await decodeAudio(blob, { limits, signal });
      const duration = pcm.samples.length / pcm.sampleRate;
      const opened = { name, duration, loudness: measureLoudness(pcm) };
      setFile(opened);
      const spoken = isAutomatic ? await detect(pcm, signal) : language;
      setStage(undefined);
      await recognize(pcm, opened, spoken);
    } catch (error) {
      if (signal.aborted || (error instanceof TinyASRError && error.code === 'ABORTED')) return;
      setProblem(describeProblem(error));
    } finally {
      if (job.current.signal === signal) {
        setStage(undefined);
        setFile(undefined);
      }
    }
  };

  const record = async () => {
    const recording = new Tape(MAX_SECONDS);
    setProblem(undefined);
    setTape(recording);
    await start({ onAudio: (samples, sampleRate) => recording.push(samples, sampleRate) });
  };

  const finish = async () => {
    const transcript = await stop();
    if (!transcript || !tape) return;
    const pcm = tape.toPCM();
    addResult({
      name: 'Recording',
      language,
      transcript,
      loudness: tape,
      audio: pcm && toWAV(pcm),
      seconds: undefined,
    });
    setTape(undefined);
  };

  const stopAll = () => {
    job.current.abort();
    setStage(undefined);
    setFile(undefined);
    void cancel();
  };

  const editText = (id: number, edited: string) =>
    setHistory((history) => ({
      ...history,
      results: history.results.map((item) => (item.id === id ? { ...item, text: edited } : item)),
    }));

  const activity: Activity = describeActivity(speech, stage, file !== undefined);
  const isBusy = activity.kind !== 'idle';
  const failure = problem ?? (speech.error && describeProblem(speech.error));
  return {
    speech,
    activity,
    isBusy,
    problem: isBusy ? undefined : failure,
    file,
    tape,
    results,
    current: results.find(({ id }) => id === currentId),
    show: (id: number) => setHistory((history) => ({ ...history, currentId: id })),
    openFile,
    record,
    finish,
    cancel: stopAll,
    editText,
  };
}

export type Workbench = ReturnType<typeof useWorkbench>;
