import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { CaptureHandlers } from '../../src/audio/capture.js';
import { TinyASRError } from '../../src/errors.js';
import { createTinyASR, getCapabilities } from '../../src/index.js';
import { MAX_QUEUE_SECONDS } from '../../src/session.js';
import type { Options, Segment, StreamOptions, Transcript } from '../../src/types.js';
import type { Command, WorkerEvent } from '../../src/worker/protocol.js';

const mocks = vi.hoisted(() => ({ openMicrophone: vi.fn() }));
vi.mock('../../src/audio/capture.js', () => mocks);

const info = {
  modelId: 'fa',
  language: 'fa',
  engineVersion: 10,
  runtime: 'simd' as const,
  fromCache: false,
};
const transcript: Transcript = { text: 'hi', language: 'fa', duration: 1, segments: [] };
const segment: Segment = { id: '0', text: 'hi' };

/** MOCK worker: records commands and lets a test answer them. */
class FakeWorker {
  static last: FakeWorker;
  static autoReady = true;
  onmessage: ((event: { data: WorkerEvent }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  commands: Command[] = [];
  terminate = vi.fn();
  constructor(readonly url: string) {
    FakeWorker.last = this;
  }
  postMessage(command: Command) {
    this.commands.push(command);
    if (command.type === 'INIT' && FakeWorker.autoReady) {
      queueMicrotask(() => this.emit({ type: 'READY', id: command.id, info }));
    }
  }
  emit(event: WorkerEvent) {
    this.onmessage?.({ data: event });
  }
  sent<T extends Command['type']>(type: T) {
    return this.commands.filter((c): c is Extract<Command, { type: T }> => c.type === type);
  }
}

const pcm = (seconds = 1) => ({ samples: new Float32Array(16_000 * seconds), sampleRate: 16_000 });
const create = (options: Partial<Options> = {}) => createTinyASR({ language: 'fa', ...options });
const code = (expected: string) =>
  expect.objectContaining({ name: 'TinyASRError', code: expected });
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakeCapture() {
  let handlers: CaptureHandlers | undefined;
  const capture = {
    sampleRate: 16_000,
    start: vi.fn((value: CaptureHandlers) => {
      handlers = value;
    }),
    stop: vi.fn(async () => undefined),
    release: vi.fn(),
    speak: (seconds: number) => handlers!.onSamples(new Float32Array(16_000 * seconds).fill(0.5)),
    unplug: () => handlers!.onLost(),
  };
  mocks.openMicrophone.mockResolvedValue(capture);
  return capture;
}

beforeEach(() => {
  FakeWorker.autoReady = true;
  FakeWorker.last = undefined as never;
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('isSecureContext', true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('createTinyASR', () => {
  test('loads the default model of the language', async () => {
    const asr = await create();
    expect(asr.info).toEqual(info);
    const { config } = FakeWorker.last.sent('INIT')[0]!;
    expect(config).toMatchObject({ modelId: 'fa', cache: true });
    expect(await WebAssembly.compile(config.wasm)).toBeInstanceOf(WebAssembly.Module);
  });

  test('uses self-hosted files when given', async () => {
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array([1])));
    await create({
      workerUrl: 'https://cdn.test/worker.js',
      wasmUrl: 'https://cdn.test/engine.wasm',
    });
    expect(FakeWorker.last.url).toBe('https://cdn.test/worker.js');
    expect(FakeWorker.last.sent('INIT')[0]!.config).toMatchObject({
      runtime: 'custom',
      wasm: new Uint8Array([1]).buffer,
    });
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await expect(create({ wasmUrl: 'https://cdn.test/engine.wasm' })).rejects.toEqual(
      code('MODEL_DOWNLOAD_FAILED'),
    );
  });

  test('rejects before starting a worker when the browser or options cannot work', async () => {
    await expect(create({ language: 'xx' })).rejects.toEqual(code('INVALID_ARGUMENT'));
    await expect(create({ signal: AbortSignal.abort() })).rejects.toEqual(code('ABORTED'));
    vi.stubGlobal('isSecureContext', false);
    await expect(create()).rejects.toThrow(/secure context/);
    expect(getCapabilities()).toMatchObject({ supported: false, webAssembly: true, simd: true });
  });

  test('reports progress, and terminates the worker on failure', async () => {
    FakeWorker.autoReady = false;
    const onProgress = vi.fn();
    const loading = create({ onProgress });
    await vi.waitFor(() => expect(FakeWorker.last.sent('INIT')).toHaveLength(1));
    const progress = { phase: 'download' as const, loaded: 1, total: 2 };
    FakeWorker.last.emit({ type: 'PROGRESS', id: 1, progress });
    FakeWorker.last.emit({
      type: 'ERROR',
      id: 1,
      error: { code: 'MODEL_INTEGRITY_FAILED', message: 'bad' },
    });
    await expect(loading).rejects.toEqual(code('MODEL_INTEGRITY_FAILED'));
    expect(onProgress).toHaveBeenCalledWith(progress);
    expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();
  });

  test('can be aborted while loading', async () => {
    FakeWorker.autoReady = false;
    const controller = new AbortController();
    const loading = create({ signal: controller.signal });
    await vi.waitFor(() => expect(FakeWorker.last.sent('INIT')).toHaveLength(1));
    controller.abort();
    await expect(loading).rejects.toEqual(code('ABORTED'));
    expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();
  });

  test('reports a worker script that cannot load', async () => {
    FakeWorker.autoReady = false;
    const loading = create();
    await vi.waitFor(() => expect(FakeWorker.last.sent('INIT')).toHaveLength(1));
    FakeWorker.last.onerror!({ message: '' });
    await expect(loading).rejects.toEqual(code('WORKER_FAILED'));
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new Error('blocked');
        }
      },
    );
    await expect(create()).rejects.toEqual(code('WORKER_FAILED'));
  });
});

describe('transcribe', () => {
  const answer = async () => {
    await vi.waitFor(() => expect(FakeWorker.last.sent('TRANSCRIBE').length).toBeGreaterThan(0));
    const { id } = FakeWorker.last.sent('TRANSCRIBE').at(-1)!;
    FakeWorker.last.emit({ type: 'RESULT', id, transcript });
  };

  test('sends a copy, so the caller keeps its samples', async () => {
    const asr = await create();
    const input = pcm();
    const result = asr.transcribe(input);
    await answer();
    expect(await result).toEqual(transcript);
    expect(FakeWorker.last.sent('TRANSCRIBE')[0]!.samples).not.toBe(input.samples);
  });

  test('reports each segment before the whole result', async () => {
    const asr = await create();
    const onSegment = vi.fn();
    const result = asr.transcribe(pcm(), { onSegment });
    await vi.waitFor(() => expect(FakeWorker.last.sent('TRANSCRIBE')).toHaveLength(1));
    const { id } = FakeWorker.last.sent('TRANSCRIBE')[0]!;
    FakeWorker.last.emit({ type: 'FINAL', id, segment });
    expect(onSegment).toHaveBeenCalledExactlyOnceWith(segment);
    await answer();
    await result;
  });

  test('rejects overlapping work and recovers afterwards', async () => {
    const asr = await create();
    const first = asr.transcribe(pcm());
    await expect(asr.transcribe(pcm())).rejects.toEqual(code('BUSY'));
    await expect(asr.startMicrophone()).rejects.toEqual(code('BUSY'));
    await answer();
    await first;
    const second = asr.transcribe(pcm());
    await settled();
    await answer();
    expect(await second).toEqual(transcript);
  });

  test('aborts at once and ignores the late result', async () => {
    const asr = await create();
    const controller = new AbortController();
    const result = asr.transcribe(pcm(), { signal: controller.signal });
    await vi.waitFor(() => expect(FakeWorker.last.sent('TRANSCRIBE')).toHaveLength(1));
    controller.abort();
    await expect(result).rejects.toEqual(code('ABORTED'));
    await answer();
    expect(FakeWorker.last.sent('CANCEL')).toHaveLength(1);
    await expect(asr.transcribe(pcm(), { signal: controller.signal })).rejects.toEqual(
      code('ABORTED'),
    );
  });

  test.each([
    ['empty audio', pcm(0), 'INVALID_ARGUMENT'],
    [
      'invalid samples',
      { samples: new Float32Array([Number.NaN]), sampleRate: 16_000 },
      'INVALID_ARGUMENT',
    ],
    ['a bad rate', { samples: new Float32Array(9), sampleRate: 1 }, 'INVALID_ARGUMENT'],
    ['something else', 'audio' as never, 'INVALID_ARGUMENT'],
    ['audio over the limit', pcm(3), 'AUDIO_TOO_LARGE'],
    ['an empty file', new Blob([]), 'AUDIO_DECODE_FAILED'],
    ['a large file', new Blob(['12345']), 'AUDIO_TOO_LARGE'],
    ['a file without decoder', new Blob(['1']), 'UNSUPPORTED_BROWSER'],
  ])('rejects %s', async (_, input, expected) => {
    const asr = await create({ limits: { maxDurationSeconds: 2, maxFileBytes: 4 } });
    await expect(asr.transcribe(input)).rejects.toEqual(code(expected));
  });

  test('decodes files with the browser and mixes channels', async () => {
    const channels = [new Float32Array(16).fill(1), new Float32Array(16).fill(0)];
    const decodeAudioData = vi.fn(async () => ({
      numberOfChannels: 2,
      sampleRate: 16_000,
      getChannelData: (i: number) => channels[i],
    }));
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = decodeAudioData;
      },
    );
    const asr = await create();
    const result = asr.transcribe(new Blob(['x']));
    await answer();
    await result;
    expect(FakeWorker.last.sent('TRANSCRIBE')[0]!.samples).toEqual(new Float32Array(16).fill(0.5));
    decodeAudioData.mockRejectedValueOnce(new Error('unknown format'));
    await expect(asr.transcribe(new Blob(['x']))).rejects.toEqual(code('AUDIO_DECODE_FAILED'));
  });

  test('finds the length of a recording that states none before decoding it', async () => {
    /** MOCK audio element: like Chrome with MediaRecorder files, it knows the length after a seek. */
    class FakeAudio {
      duration = Infinity;
      ondurationchange: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_url: string) {
        queueMicrotask(() => this.ondurationchange?.());
      }
      set currentTime(_seconds: number) {
        this.duration = 7_200;
        queueMicrotask(() => this.ondurationchange?.());
      }
      removeAttribute() {}
    }
    const decodeAudioData = vi.fn();
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = decodeAudioData;
      },
    );
    const asr = await create();
    await expect(asr.transcribe(new Blob(['x']))).rejects.toThrow(/7200 s long/);
    expect(decodeAudioData).not.toHaveBeenCalled();
  });

  test('a crash ends the engine', async () => {
    const asr = await create();
    const result = asr.transcribe(pcm());
    await vi.waitFor(() => expect(FakeWorker.last.sent('TRANSCRIBE')).toHaveLength(1));
    FakeWorker.last.emit({
      type: 'ERROR',
      id: 2,
      error: { code: 'WORKER_FAILED', message: 'trap' },
    });
    await expect(result).rejects.toEqual(code('WORKER_FAILED'));
    await expect(asr.transcribe(pcm())).rejects.toEqual(code('WORKER_FAILED'));
  });

  test('gives control back while the browser is still decoding', async () => {
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = () => new Promise(() => undefined);
      },
    );
    const asr = await create();
    const controller = new AbortController();
    const stuck = asr.transcribe(new Blob(['x']), { signal: controller.signal });
    controller.abort();
    await expect(stuck).rejects.toEqual(code('ABORTED'));
    const alsoStuck = asr.transcribe(new Blob(['x']));
    await asr.dispose();
    await expect(alsoStuck).rejects.toEqual(code('DISPOSED'));
  });

  test('reports DISPOSED after a crash and dispose', async () => {
    const asr = await create();
    FakeWorker.last.onerror!({ message: 'crash' });
    await asr.dispose();
    await expect(asr.transcribe(pcm())).rejects.toEqual(code('DISPOSED'));
  });

  test('dispose rejects running work, is terminal and can be repeated', async () => {
    const asr = await create();
    const result = asr.transcribe(pcm());
    await vi.waitFor(() => expect(FakeWorker.last.sent('TRANSCRIBE')).toHaveLength(1));
    await asr.dispose();
    await asr.dispose();
    await expect(result).rejects.toEqual(code('DISPOSED'));
    await expect(asr.transcribe(pcm())).rejects.toEqual(code('DISPOSED'));
    expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();
  });
});

describe('startMicrophone', () => {
  async function record(options: StreamOptions = {}) {
    const capture = fakeCapture();
    const asr = await create();
    const session = await asr.startMicrophone(options);
    const { id } = FakeWorker.last.sent('START')[0]!;
    return { asr, session, capture, id, worker: FakeWorker.last };
  }

  test('streams audio and events, then returns the transcript', async () => {
    const [onPartial, onFinal, onLevel] = [vi.fn(), vi.fn(), vi.fn()];
    const { asr, session, capture, id, worker } = await record({ onPartial, onFinal, onLevel });
    capture.speak(0.1);
    worker.emit({ type: 'PARTIAL', id, segment });
    worker.emit({ type: 'FINAL', id, segment });
    const stopped = session.stop();
    expect(session.stop()).toBe(stopped);
    await settled();
    worker.emit({ type: 'RESULT', id, transcript });
    expect(await stopped).toEqual(transcript);
    expect(onPartial).toHaveBeenCalledExactlyOnceWith(segment);
    expect(onFinal).toHaveBeenCalledExactlyOnceWith(segment);
    expect(onLevel).toHaveBeenCalledWith(0.5);
    expect(worker.sent('AUDIO')).toHaveLength(1);
    expect(capture.stop).toHaveBeenCalledOnce();
    await expect(asr.startMicrophone()).resolves.toBeDefined();
  });

  test('hands out copies of the audio, before it moves to the worker', async () => {
    const onAudio = vi.fn();
    const { capture, worker } = await record({ onAudio });
    capture.speak(0.1);
    const [samples, sampleRate] = onAudio.mock.calls[0]!;
    expect(sampleRate).toBe(16_000);
    expect(samples).toEqual(worker.sent('AUDIO')[0]!.samples);
    expect(samples).not.toBe(worker.sent('AUDIO')[0]!.samples);
  });

  test('cancel releases the microphone and silences later events', async () => {
    const onFinal = vi.fn();
    const { asr, session, capture, id, worker } = await record({ onFinal });
    await session.cancel();
    await session.cancel();
    worker.emit({ type: 'FINAL', id, segment });
    expect(onFinal).not.toHaveBeenCalled();
    expect(capture.release).toHaveBeenCalledOnce();
    await expect(session.stop()).rejects.toEqual(code('ABORTED'));
    await expect(asr.startMicrophone()).resolves.toBeDefined();
  });

  test('can be aborted, also while stopping', async () => {
    const controller = new AbortController();
    const onError = vi.fn();
    const { session, capture, worker } = await record({ signal: controller.signal, onError });
    const stopped = session.stop();
    await settled();
    expect(worker.sent('STOP')).toHaveLength(1);
    controller.abort();
    await expect(stopped).rejects.toEqual(code('ABORTED'));
    expect(capture.release).toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  test('stops with an error instead of dropping speech on a slow device', async () => {
    const onError = vi.fn();
    const { session, capture, id, worker } = await record({ onError });
    capture.speak(MAX_QUEUE_SECONDS);
    worker.emit({ type: 'ACK', id, samples: 16_000 });
    capture.speak(1);
    expect(onError).not.toHaveBeenCalled();
    capture.speak(0.1);
    capture.speak(0.1);
    expect(onError).toHaveBeenCalledExactlyOnceWith(code('AUDIO_OVERRUN'));
    expect(capture.release).toHaveBeenCalled();
    await expect(session.stop()).rejects.toEqual(code('AUDIO_OVERRUN'));
  });

  test('reports an unplugged microphone and a crash once', async () => {
    const onError = vi.fn();
    const { capture, worker } = await record({ onError });
    capture.unplug();
    worker.onerror!({ message: 'crash' });
    expect(onError).toHaveBeenCalledExactlyOnceWith(code('MIC_UNAVAILABLE'));
  });

  test('disposing while recording releases the microphone', async () => {
    const onError = vi.fn();
    const { asr, session, capture } = await record({ onError });
    await asr.dispose();
    expect(capture.release).toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    await expect(session.stop()).rejects.toEqual(code('DISPOSED'));
  });

  test('disposing during the permission prompt releases the microphone', async () => {
    const capture = fakeCapture();
    const asr = await create();
    let allow: (value: unknown) => void = () => undefined;
    mocks.openMicrophone.mockReturnValueOnce(
      new Promise((resolve) => {
        allow = resolve;
      }),
    );
    const starting = asr.startMicrophone();
    await asr.dispose();
    allow(capture);
    await expect(starting).rejects.toEqual(code('DISPOSED'));
    expect(capture.release).toHaveBeenCalledOnce();
  });

  test('a denied permission leaves the engine usable', async () => {
    const asr = await create();
    mocks.openMicrophone.mockRejectedValueOnce(new TinyASRError('MIC_PERMISSION_DENIED', 'no'));
    await expect(asr.startMicrophone()).rejects.toEqual(code('MIC_PERMISSION_DENIED'));
    fakeCapture();
    await expect(asr.startMicrophone()).resolves.toBeDefined();
  });
});
