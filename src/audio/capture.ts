import { TinyASRError, abortable, throwIfAborted, toTinyASRError } from '../errors.js';

const FLUSH_TIMEOUT_MS = 500;

export interface CaptureHandlers {
  onSamples: (samples: Float32Array) => void;
  /** The microphone disappeared while recording. */
  onLost: () => void;
}

export interface Capture {
  readonly sampleRate: number;
  start(handlers: CaptureHandlers): void;
  /** Delivers the audio still buffered, then releases the microphone. */
  stop(): Promise<void>;
  /** Releases the microphone at once. */
  release(): void;
}

function microphoneError(cause: unknown): TinyASRError {
  const name = cause instanceof Error || cause instanceof DOMException ? cause.name : '';
  return name === 'NotAllowedError' || name === 'SecurityError'
    ? new TinyASRError('MIC_PERMISSION_DENIED', 'Microphone access was denied', { cause })
    : new TinyASRError('MIC_UNAVAILABLE', 'No usable microphone was found', { cause });
}

async function requestStream(): Promise<MediaStream> {
  if (!globalThis.navigator?.mediaDevices?.getUserMedia || typeof AudioWorkletNode !== 'function') {
    throw new TinyASRError(
      'UNSUPPORTED_BROWSER',
      'Recording needs a secure context (HTTPS or localhost), a microphone API and AudioWorklet',
    );
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
  } catch (cause) {
    throw microphoneError(cause);
  }
}

/** Asks for the microphone and prepares, but does not start, recording. */
export async function openMicrophone(workletUrl: string, signal?: AbortSignal): Promise<Capture> {
  throwIfAborted(signal);
  // The permission prompt can stay open for ever, or be answered after the caller gave up.
  const stream = await abortable(requestStream(), signal, (late) => {
    for (const track of late.getTracks()) track.stop();
  });
  let context: AudioContext | undefined;
  const release = () => {
    for (const track of stream.getTracks()) {
      track.onended = null;
      track.stop();
    }
    if (context && context.state !== 'closed') void context.close().catch(() => undefined);
  };
  try {
    context = new AudioContext();
    await abortable(context.audioWorklet.addModule(workletUrl), signal);
    await abortable(context.resume(), signal);
    return createCapture(stream, context, release);
  } catch (error) {
    release();
    throw toTinyASRError(error, 'MIC_UNAVAILABLE');
  }
}

function createCapture(stream: MediaStream, context: AudioContext, release: () => void): Capture {
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, 'tinyasr-pcm-capture', { numberOfOutputs: 0 });
  let flushed: () => void = () => undefined;

  return {
    sampleRate: context.sampleRate,
    start({ onSamples, onLost }) {
      node.port.onmessage = ({ data }: MessageEvent<Float32Array | null>) => {
        if (data) onSamples(data);
        else flushed();
      };
      for (const track of stream.getAudioTracks()) {
        track.onended = onLost;
        // Unplugged during the set-up: that event is not repeated.
        if (track.readyState === 'ended') queueMicrotask(onLost);
      }
      source.connect(node);
    },
    async stop() {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, FLUSH_TIMEOUT_MS);
        flushed = () => {
          clearTimeout(timer);
          resolve();
        };
        node.port.postMessage(null);
      });
      source.disconnect();
      release();
    },
    release() {
      node.port.onmessage = null;
      source.disconnect();
      release();
    },
  };
}
