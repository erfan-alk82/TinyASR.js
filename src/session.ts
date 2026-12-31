import type { Capture } from './audio/capture.js';
import { TinyASRError, aborted } from './errors.js';
import type { Session, StreamOptions, Transcript } from './types.js';
import type { WorkerClient } from './worker/client.js';

/**
 * Audio that may wait for the engine. Its re-decoding of a sentence can take seconds at a pause and
 * then catches up, so a short queue would fail on devices that keep up on average.
 */
export const MAX_QUEUE_SECONDS = 10;

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const value of samples) sum += value * value;
  return Math.sqrt(sum / samples.length);
}

/** Connects an open microphone to the worker. `onEnd` runs once, however the session ends. */
export function startSession(
  client: WorkerClient,
  capture: Capture,
  options: StreamOptions,
  onEnd: () => void,
): Session {
  const { signal } = options;
  let state: 'recording' | 'stopping' | 'ended' = 'recording';
  let queuedSamples = 0;
  let failure: TinyASRError | undefined;
  let result: Promise<Transcript> | undefined;

  const end = () => {
    if (state === 'ended') return;
    state = 'ended';
    signal?.removeEventListener('abort', discard);
    capture.release();
    onEnd();
  };

  const fail = (error: TinyASRError) => {
    if (state === 'ended') return;
    failure = error;
    end();
    if (error.code !== 'DISPOSED') options.onError?.(error);
  };

  const live = client.startLive(capture.sampleRate, {
    onAck: (samples) => (queuedSamples -= samples),
    onPartial: (segment) => options.onPartial?.(segment),
    onFinal: (segment) => options.onFinal?.(segment),
    onFailure: fail,
  });

  function discard() {
    if (state === 'ended') return;
    failure = aborted();
    end();
    live.cancel();
  }

  function failAndDiscard(error: TinyASRError) {
    if (state !== 'recording') return;
    fail(error);
    live.cancel();
  }

  signal?.addEventListener('abort', discard, { once: true });
  capture.start({
    onSamples: (samples) => {
      if (state === 'ended') return;
      options.onLevel?.(rms(samples));
      // A copy, because sending moves the block to the worker.
      options.onAudio?.(samples.slice(), capture.sampleRate);
      queuedSamples += samples.length;
      // Losing speech silently would be worse than stopping.
      if (queuedSamples > MAX_QUEUE_SECONDS * capture.sampleRate) {
        failAndDiscard(
          new TinyASRError('AUDIO_OVERRUN', 'This device recognizes speech slower than real time'),
        );
        return;
      }
      live.send(samples as Float32Array<ArrayBuffer>);
    },
    onLost: () =>
      failAndDiscard(new TinyASRError('MIC_UNAVAILABLE', 'The microphone was disconnected')),
  });

  async function finish(): Promise<Transcript> {
    if (failure) throw failure;
    state = 'stopping';
    await capture.stop();
    if (failure) throw failure;
    try {
      return await live.stop();
    } finally {
      end();
    }
  }

  return {
    stop: () => (result ??= finish()),
    cancel: async () => discard(),
  };
}
