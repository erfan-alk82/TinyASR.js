import { TinyASRError } from '../errors.js';
import type { Limits, PCM } from '../types.js';
import { ENGINE_SAMPLE_RATE, downmix, isSupportedSampleRate } from './resample.js';

export const DEFAULT_LIMITS: Required<Limits> = {
  maxFileBytes: 50 * 1024 * 1024,
  maxDurationSeconds: 600,
};

const METADATA_TIMEOUT_MS = 3_000;

function assertDuration(seconds: number, limits: Required<Limits>): void {
  if (seconds > limits.maxDurationSeconds) {
    throw new TinyASRError(
      'AUDIO_TOO_LARGE',
      `The audio is ${Math.round(seconds)} s long; the limit is ${limits.maxDurationSeconds} s`,
    );
  }
}

/** The duration of a file, or undefined when the browser cannot tell without decoding it. */
function readDuration(blob: Blob): Promise<number | undefined> {
  if (typeof Audio !== 'function') return Promise.resolve(undefined);
  const audio = new Audio();
  const url = URL.createObjectURL(blob);
  return new Promise<number | undefined>((resolve) => {
    const timer = setTimeout(() => resolve(undefined), METADATA_TIMEOUT_MS);
    const finish = (duration?: number) => {
      clearTimeout(timer);
      resolve(duration);
    };
    audio.ondurationchange = () => {
      if (Number.isFinite(audio.duration)) finish(audio.duration);
      // Recorded WebM often states no duration; seeking past its end makes the browser find it.
      else if (audio.duration === Infinity) audio.currentTime = Number.MAX_SAFE_INTEGER;
    };
    audio.onerror = () => finish();
    audio.preload = 'metadata';
    audio.src = url;
  }).finally(() => {
    audio.ondurationchange = audio.onerror = null;
    audio.removeAttribute('src');
    URL.revokeObjectURL(url);
  });
}

async function decodeBlob(blob: Blob, limits: Required<Limits>): Promise<PCM> {
  if (blob.size === 0) throw new TinyASRError('AUDIO_DECODE_FAILED', 'The audio file is empty');
  if (blob.size > limits.maxFileBytes) {
    throw new TinyASRError(
      'AUDIO_TOO_LARGE',
      `The file has ${blob.size} bytes; the limit is ${limits.maxFileBytes}`,
    );
  }
  if (typeof OfflineAudioContext !== 'function') {
    throw new TinyASRError('UNSUPPORTED_BROWSER', 'This browser cannot decode audio files');
  }
  // A small compressed file can hold hours of audio, so check before decoding all of it.
  assertDuration((await readDuration(blob)) ?? 0, limits);
  try {
    const bytes = await blob.arrayBuffer();
    // decodeAudioData resamples to the rate of its context.
    const context = new OfflineAudioContext(1, 1, ENGINE_SAMPLE_RATE);
    return fromAudioBuffer(await context.decodeAudioData(bytes));
  } catch (cause) {
    throw new TinyASRError('AUDIO_DECODE_FAILED', 'This browser cannot decode the audio file', {
      cause,
    });
  }
}

const fromAudioBuffer = (buffer: AudioBuffer): PCM => ({
  samples: downmix(
    Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)),
  ),
  sampleRate: buffer.sampleRate,
});

const isPCM = (input: unknown): input is PCM =>
  typeof input === 'object' &&
  input !== null &&
  (input as PCM).samples instanceof Float32Array &&
  typeof (input as PCM).sampleRate === 'number';

const isAudioBuffer = (input: unknown): input is AudioBuffer =>
  typeof AudioBuffer === 'function' && input instanceof AudioBuffer;

/** NaN and infinities survive multiplication by zero as NaN, so one sum shows them all. */
function isFinite(samples: Float32Array): boolean {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * 0;
  return sum === 0;
}

export function assertValid({ samples, sampleRate }: PCM): void {
  if (!isSupportedSampleRate(sampleRate)) {
    throw new TinyASRError('INVALID_ARGUMENT', `Unsupported sample rate: ${sampleRate}`);
  }
  if (samples.length === 0) throw new TinyASRError('INVALID_ARGUMENT', 'The audio is empty');
  if (!isFinite(samples)) {
    throw new TinyASRError('INVALID_ARGUMENT', 'The audio contains NaN or infinite samples');
  }
}

/** Turns any accepted input into validated mono PCM. The result may share memory with the input. */
export async function decodeInput(
  input: Blob | AudioBuffer | PCM,
  limits: Required<Limits>,
): Promise<PCM> {
  const pcm = await toPCM(input, limits);
  assertValid(pcm);
  assertDuration(pcm.samples.length / pcm.sampleRate, limits);
  return pcm;
}

async function toPCM(input: Blob | AudioBuffer | PCM, limits: Required<Limits>): Promise<PCM> {
  if (input instanceof Blob) return decodeBlob(input, limits);
  if (isAudioBuffer(input)) return fromAudioBuffer(input);
  if (isPCM(input)) return input;
  throw new TinyASRError('INVALID_ARGUMENT', 'Expected a Blob, an AudioBuffer or PCM samples');
}
