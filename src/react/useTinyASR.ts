import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { PCM, Transcript } from '../types.js';
import { SpeechStore } from './store.js';
import type { HookOptions, Snapshot, StartOptions } from './store.js';

/** Runs before the effects of child components, which may already call `load`. */
const useEarlyEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Methods never reject: failures appear in `error`. */
export interface UseTinyASR extends Snapshot {
  /** Downloads the model and starts the engine. Resolves to whether it is ready. */
  load(): Promise<boolean>;
  /** Asks for the microphone and records. Loads first if needed. Call it from a user gesture. */
  start(options?: StartOptions): Promise<void>;
  stop(): Promise<Transcript | undefined>;
  transcribe(input: Blob | AudioBuffer | PCM): Promise<Transcript | undefined>;
  /** Drops the current operation. A loaded engine stays loaded. */
  cancel(): Promise<void>;
  /** Drops the engine and all results. */
  reset(): Promise<void>;
}

/**
 * Local speech recognition as React state. Nothing is downloaded and no permission is requested
 * until `load`, `start` or `transcribe` is called. Changing an option resets to `idle`.
 */
export function useTinyASR(options: HookOptions): UseTinyASR {
  const [store] = useState(() => new SpeechStore());
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  const latest = useRef(options);
  useEarlyEffect(() => {
    latest.current = options;
  });

  const key = JSON.stringify(options, Object.keys({ ...options, ...options.limits }).sort());
  useEarlyEffect(() => {
    store.attach();
    return () => store.detach();
  }, [store, key]);

  const load = useCallback(() => store.load(latest.current), [store]);
  const start = useCallback(
    // Buttons may pass their event here, so take only what is known.
    (startOptions?: StartOptions) => store.start(latest.current, startOptions),
    [store],
  );
  const stop = useCallback(() => store.stop(), [store]);
  const cancel = useCallback(() => store.cancel(), [store]);
  const reset = useCallback(() => store.reset(), [store]);
  const transcribe = useCallback(
    (input: Blob | AudioBuffer | PCM) => store.transcribe(latest.current, input),
    [store],
  );

  return useMemo(
    () => ({ ...snapshot, load, start, stop, transcribe, cancel, reset }),
    [snapshot, load, start, stop, transcribe, cancel, reset],
  );
}
