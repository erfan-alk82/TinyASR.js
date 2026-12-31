import { ENGINE_SAMPLE_RATE, Resampler } from '../audio/resample.js';
import { TinyASRError, serializeError, throwIfAborted } from '../errors.js';
import { loadAsset } from '../models/download.js';
import type { ModelAsset } from '../models/manifest.js';
import { joinSegments, toSegment } from '../text.js';
import type { DetectedLanguage, Segment, Transcript, Word } from '../types.js';
import { createEngine } from '../wasm/adapter.js';
import { createDetector } from '../wasm/detector.js';
import type { Engine, StreamEvent, StreamRecognizer } from '../wasm/adapter.js';
import { PROTOCOL_VERSION } from './protocol.js';
import type { Command, DetectConfig, InitConfig, WorkerEvent } from './protocol.js';

/** Audio recognized between two checks for cancellation. */
const BLOCK_SECONDS = 5;
/** Audio searched for speech at a time. The detector uses 30 s of speech at most. */
const DETECT_SAMPLES = 60 * ENGINE_SAMPLE_RATE;

type Job = Extract<Command, { type: 'INIT' | 'DETECT' | 'TRANSCRIBE' }>;

const isJob = (command: Command): command is Job =>
  command.type === 'INIT' || command.type === 'DETECT' || command.type === 'TRANSCRIBE';

interface LiveSession {
  recognizer: StreamRecognizer;
  resampler: Resampler;
  sampleRate: number;
  received: number;
  segments: Segment[];
}

/** Lets queued messages, such as CANCEL, arrive between blocks of synchronous work. */
const yieldToMessages = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function concat(first: Float32Array, second: Float32Array): Float32Array {
  const all = new Float32Array(first.length + second.length);
  all.set(first);
  all.set(second, first.length);
  return all;
}

/**
 * The worker's side of the protocol. Commands run strictly one after another; CANCEL alone acts at
 * once, by aborting the job it names.
 */
export class InferenceHost {
  readonly #post: (event: WorkerEvent) => void;
  readonly #cancelled = new Map<number, AbortController>();
  #queue: Promise<void> = Promise.resolve();
  #engine: Engine | undefined;
  #language = '';
  readonly #sessions = new Map<number, LiveSession>();

  constructor(post: (event: WorkerEvent) => void) {
    this.#post = post;
  }

  /** Accepts a command. The promise resolves when it has been processed. */
  handle(command: Command): Promise<void> {
    if (command.type === 'CANCEL') {
      this.#cancelled.get(command.id)?.abort();
      this.#queue = this.#queue.then(() => this.#endSession(command.id));
      return this.#queue;
    }
    if (isJob(command)) {
      this.#cancelled.set(command.id, new AbortController());
    }
    this.#queue = this.#queue.then(async () => {
      try {
        await this.#run(command);
      } catch (error) {
        this.#endSession(command.id);
        this.#post({ type: 'ERROR', id: command.id, error: serializeError(error) });
      }
    });
    return this.#queue;
  }

  async #run(command: Exclude<Command, { type: 'CANCEL' }>): Promise<void> {
    switch (command.type) {
      case 'START':
        return this.#start(command.id, command.sampleRate);
      case 'AUDIO':
        return this.#audio(command.id, command.samples);
      case 'STOP':
        return this.#stop(command.id);
      default:
        return this.#runJob(command);
    }
  }

  async #runJob(command: Job): Promise<void> {
    const signal = this.#cancelled.get(command.id)!.signal;
    try {
      throwIfAborted(signal);
      if (command.type === 'TRANSCRIBE') return await this.#transcribe(command, signal);
      if (command.protocol !== PROTOCOL_VERSION) {
        throw new TinyASRError(
          'WORKER_FAILED',
          `The worker script speaks protocol ${PROTOCOL_VERSION}, the page ${command.protocol}`,
        );
      }
      if (command.type === 'DETECT') {
        return await this.#detect(command.id, command.config, signal);
      }
      return await this.#init(command.id, command.config, signal);
    } finally {
      this.#cancelled.delete(command.id);
    }
  }

  /** Loads two files at once and reports their progress as one. */
  async #loadBoth(
    id: number,
    [first, second]: readonly [ModelAsset, ModelAsset],
    cache: boolean,
    signal: AbortSignal,
  ) {
    const total = first.bytes + second.bytes;
    const received = new Map<string, number>();
    const load = (asset: ModelAsset) =>
      loadAsset(asset, {
        cache,
        signal,
        onBytes: (bytes) => {
          received.set(asset.sha256, bytes);
          const loaded = [...received.values()].reduce((sum, value) => sum + value, 0);
          this.#post({ type: 'PROGRESS', id, progress: { phase: 'download', loaded, total } });
        },
      });

    const files = await Promise.all([load(first), load(second)]);
    this.#post({ type: 'PROGRESS', id, progress: { phase: 'verify', loaded: total, total } });
    return files;
  }

  async #detect(id: number, config: DetectConfig, signal: AbortSignal): Promise<void> {
    const { detector: asset, vad, cache, wasm, languages, samples, sampleRate } = config;
    const [detectorFile, vadFile] = await this.#loadBoth(id, [asset, vad], cache, signal);
    const detector = await createDetector({
      wasm,
      detector: detectorFile.bytes,
      vad: vadFile.bytes,
    });
    try {
      throwIfAborted(signal);
      const resampler = new Resampler(sampleRate);
      const audio = concat(resampler.push(samples), resampler.flush());
      // The first minute in which somebody speaks decides.
      let detected: DetectedLanguage | null = null;
      for (let from = 0; from < audio.length && !detected; from += DETECT_SAMPLES) {
        detected = detector.detect(audio.subarray(from, from + DETECT_SAMPLES), languages);
        await yieldToMessages();
        throwIfAborted(signal);
      }
      this.#post({ type: 'DETECTED', id, detected });
    } finally {
      detector.free();
    }
  }

  async #init(id: number, config: InitConfig, signal: AbortSignal): Promise<void> {
    const { asr, vad, cache, modelId, language, runtime, wasm } = config;
    const [asrFile, vadFile] = await this.#loadBoth(id, [asr, vad], cache, signal);
    this.#post({ type: 'PROGRESS', id, progress: { phase: 'initialize', loaded: 0, total: 1 } });
    this.#engine = await createEngine({ wasm, asr: asrFile.bytes, vad: vadFile.bytes });
    this.#language = language;
    throwIfAborted(signal);
    this.#post({ type: 'PROGRESS', id, progress: { phase: 'initialize', loaded: 1, total: 1 } });
    const fromCache = asrFile.fromCache && vadFile.fromCache;
    const info = { modelId, language, engineVersion: this.#engine.version, runtime, fromCache };
    this.#post({ type: 'READY', id, info });
  }

  #requireEngine(): Engine {
    if (!this.#engine) throw new TinyASRError('WORKER_FAILED', 'The engine is not initialized');
    return this.#engine;
  }

  async #transcribe(
    { id, samples, sampleRate }: Extract<Command, { type: 'TRANSCRIBE' }>,
    signal: AbortSignal,
  ): Promise<void> {
    const duration = samples.length / sampleRate;
    const resampler = new Resampler(sampleRate);
    const recognizer = this.#requireEngine().createFile(this.#language);
    const segments: Segment[] = [];

    const drain = async () => {
      for (;;) {
        const words = recognizer.next();
        const loaded = Math.min(duration, recognizer.position());
        this.#post({
          type: 'PROGRESS',
          id,
          progress: { phase: 'transcribe', loaded, total: duration },
        });
        await yieldToMessages();
        throwIfAborted(signal);
        if (!words) return;
        if (!words.length) continue;
        const segment = toSegment(String(segments.length), words);
        segments.push(segment);
        this.#post({ type: 'FINAL', id, segment });
      }
    };

    try {
      const block = Math.ceil(sampleRate * BLOCK_SECONDS);
      for (let offset = 0; offset < samples.length; offset += block) {
        recognizer.push(resampler.push(samples.subarray(offset, offset + block)));
        await drain();
      }
      recognizer.push(resampler.flush());
      recognizer.finish();
      await drain();
    } finally {
      recognizer.free();
    }
    this.#post({ type: 'RESULT', id, transcript: this.#toTranscript(segments, duration) });
  }

  #toTranscript(segments: Segment[], duration: number): Transcript {
    return { text: joinSegments(segments), language: this.#language, duration, segments };
  }

  #start(id: number, sampleRate: number): void {
    this.#sessions.set(id, {
      recognizer: this.#requireEngine().createStream(this.#language),
      resampler: new Resampler(sampleRate),
      sampleRate,
      received: 0,
      segments: [],
    });
    this.#post({ type: 'STARTED', id });
  }

  #audio(id: number, samples: Float32Array): void {
    const session = this.#sessions.get(id);
    // Audio still on its way when its session was cancelled.
    if (!session) return;
    session.received += samples.length;
    this.#publish(id, session, session.recognizer.push(session.resampler.push(samples)));
    this.#post({ type: 'ACK', id, samples: samples.length });
  }

  #stop(id: number): void {
    const session = this.#sessions.get(id);
    if (!session) return;
    this.#publish(id, session, session.recognizer.push(session.resampler.flush()));
    this.#publish(id, session, session.recognizer.finish());
    this.#endSession(id);
    const transcript = this.#toTranscript(session.segments, session.received / session.sampleRate);
    this.#post({ type: 'RESULT', id, transcript });
  }

  #endSession(id: number): void {
    this.#sessions.get(id)?.recognizer.free();
    this.#sessions.delete(id);
  }

  #publish(id: number, session: LiveSession, events: StreamEvent[]): void {
    for (const event of events) {
      // "replace" needs upstream's optional paragraph model, which is not loaded; "eou" adds no text.
      if (event.type === 'commit' && event.words.length) {
        this.#commit(id, session, event.words);
      } else if (event.type === 'partial') {
        const segment = toSegment(String(session.segments.length), [...event.open, ...event.tail]);
        this.#post({ type: 'PARTIAL', id, segment });
      }
    }
  }

  #commit(id: number, session: LiveSession, words: Word[]): void {
    const segment = toSegment(String(session.segments.length), words);
    session.segments.push(segment);
    this.#post({ type: 'FINAL', id, segment });
  }
}
