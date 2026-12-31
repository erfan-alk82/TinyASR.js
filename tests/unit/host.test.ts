import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Engine, StreamEvent } from '../../src/wasm/adapter.js';
import { InferenceHost } from '../../src/worker/host.js';
import { PROTOCOL_VERSION } from '../../src/worker/protocol.js';
import type { InitConfig, WorkerEvent } from '../../src/worker/protocol.js';
import { makeAsset } from '../helpers.js';

// MOCK engine: no recognition happens here. tests/integration uses the real one.
const mocks = vi.hoisted(() => ({ createEngine: vi.fn(), createDetector: vi.fn() }));
vi.mock('../../src/wasm/adapter.js', () => ({ createEngine: mocks.createEngine }));
vi.mock('../../src/wasm/detector.js', () => ({ createDetector: mocks.createDetector }));

const asr = makeAsset('asr', 'asr');
const vad = makeAsset('vad', 'vad');
const word = (text: string, start: number) => ({ text, start, end: start + 0.5 });

function setup() {
  const file = {
    push: vi.fn(),
    finish: vi.fn(),
    next: vi.fn(),
    position: vi.fn(() => 1),
    free: vi.fn(),
  };
  const stream = {
    push: vi.fn((): StreamEvent[] => []),
    finish: vi.fn((): StreamEvent[] => []),
    free: vi.fn(),
  };
  const engine = { version: 10, createFile: vi.fn(() => file), createStream: vi.fn(() => stream) };
  mocks.createEngine.mockResolvedValue(engine satisfies Engine);
  const events: WorkerEvent[] = [];
  const host = new InferenceHost((event) => events.push(event));
  const config: InitConfig = {
    modelId: 'm',
    language: 'en',
    asr: asr.asset,
    vad: vad.asset,
    cache: false,
    wasm: new ArrayBuffer(0),
    runtime: 'simd',
  };
  const init = (protocol = PROTOCOL_VERSION) =>
    host.handle({ type: 'INIT', id: 1, protocol, config });
  const ofType = <T extends WorkerEvent['type']>(type: T) =>
    events.filter((event): event is Extract<WorkerEvent, { type: T }> => event.type === type);
  return { host, events, init, file, stream, engine, ofType };
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(url === asr.asset.url ? asr.body : vad.body),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('loading', () => {
  test('reports progress over both files, then what was loaded', async () => {
    const { init, ofType } = setup();
    await init();
    const total = asr.asset.bytes + vad.asset.bytes;
    const downloads = ofType('PROGRESS').filter(({ progress }) => progress.phase === 'download');
    expect(downloads.at(-1)!.progress).toEqual({ phase: 'download', loaded: total, total });
    expect(ofType('READY')[0]!.info).toEqual({
      modelId: 'm',
      language: 'en',
      engineVersion: 10,
      runtime: 'simd',
      fromCache: false,
    });
  });

  test('refuses a page with another protocol version', async () => {
    const { init, ofType } = setup();
    await init(PROTOCOL_VERSION + 1);
    expect(ofType('ERROR')[0]!.error.message).toMatch(/protocol/);
  });

  test('can be cancelled', async () => {
    const { host, init, ofType } = setup();
    const loading = init();
    void host.handle({ type: 'CANCEL', id: 1 });
    await loading;
    expect(ofType('ERROR')[0]!.error.code).toBe('ABORTED');
    expect(ofType('READY')).toHaveLength(0);
  });

  test('reports commands sent before it', async () => {
    const { host, ofType } = setup();
    await host.handle({ type: 'START', id: 5, sampleRate: 16_000 });
    expect(ofType('ERROR')[0]).toMatchObject({ id: 5, error: { code: 'WORKER_FAILED' } });
  });
});

describe('transcription', () => {
  test('feeds the recording in blocks and returns numbered segments', async () => {
    const { host, init, file, ofType } = setup();
    await init();
    file.next
      .mockReturnValueOnce([word('One.', 0)])
      .mockReturnValueOnce(undefined)
      .mockReturnValueOnce([])
      .mockReturnValueOnce([word('Two.', 6)]);
    await host.handle({
      type: 'TRANSCRIBE',
      id: 2,
      samples: new Float32Array(8 * 16_000),
      sampleRate: 16_000,
    });
    const { transcript } = ofType('RESULT')[0]!;
    expect(transcript).toMatchObject({ text: 'One. Two.', language: 'en', duration: 8 });
    expect(transcript.segments.map(({ id, start }) => [id, start])).toEqual([
      ['0', 0],
      ['1', 6],
    ]);
    // Each segment is also sent on its own, before the whole result.
    expect(ofType('FINAL').map(({ id, segment }) => [id, segment])).toEqual(
      transcript.segments.map((segment) => [2, segment]),
    );
    expect(file.push.mock.calls.map(([samples]) => samples.length)).toEqual([80_000, 48_000, 0]);
    expect(file.free).toHaveBeenCalledOnce();
  });

  test('stops between blocks when cancelled, and frees the recognizer', async () => {
    const { host, init, file, ofType } = setup();
    await init();
    file.push.mockImplementationOnce(() => void host.handle({ type: 'CANCEL', id: 2 }));
    await host.handle({
      type: 'TRANSCRIBE',
      id: 2,
      samples: new Float32Array(60 * 16_000),
      sampleRate: 16_000,
    });
    expect(ofType('ERROR')[0]!.error.code).toBe('ABORTED');
    expect(file.push).toHaveBeenCalledOnce();
    expect(file.free).toHaveBeenCalledOnce();
  });
});

describe('language detection', () => {
  const detected = { language: 'fa', confidence: 0.9 };
  function setupDetector() {
    const context = setup();
    const detector = { detect: vi.fn(() => detected as typeof detected | null), free: vi.fn() };
    mocks.createDetector.mockResolvedValue(detector);
    const detect = (
      protocol = PROTOCOL_VERSION,
      samples = new Float32Array(48_000),
      sampleRate = 48_000,
    ) =>
      context.host.handle({
        type: 'DETECT',
        id: 3,
        protocol,
        config: {
          detector: asr.asset,
          vad: vad.asset,
          cache: false,
          wasm: new ArrayBuffer(0),
          languages: ['en', 'fa'],
          samples,
          sampleRate,
        },
      });
    return { ...context, detector, detect };
  }

  test('works without an engine, on audio at the engine rate', async () => {
    const { detector, detect, ofType } = setupDetector();
    await detect();
    expect(ofType('DETECTED')).toEqual([{ type: 'DETECTED', id: 3, detected }]);
    const [samples, languages] = detector.detect.mock.calls[0]! as unknown as [
      Float32Array,
      string[],
    ];
    expect(samples).toHaveLength(16_000);
    expect(languages).toEqual(['en', 'fa']);
    expect(detector.free).toHaveBeenCalledOnce();
  });

  test('goes on to the next minute until somebody speaks', async () => {
    const { detector, detect, ofType } = setupDetector();
    detector.detect.mockReturnValueOnce(null);
    await detect(PROTOCOL_VERSION, new Float32Array(150 * 16_000), 16_000);
    expect(detector.detect).toHaveBeenCalledTimes(2);
    expect(ofType('DETECTED')[0]!.detected).toEqual(detected);
  });

  test('frees the detector when it fails, and refuses another protocol version', async () => {
    const { detector, detect, ofType } = setupDetector();
    detector.detect.mockImplementationOnce(() => {
      throw new Error('trap');
    });
    await detect();
    expect(detector.free).toHaveBeenCalledOnce();
    await detect(PROTOCOL_VERSION + 1);
    expect(ofType('ERROR').map(({ error }) => error.message)).toEqual([
      'trap',
      expect.stringMatching(/protocol/),
    ]);
  });
});

describe('live session', () => {
  const samples = () => new Float32Array(1_600);

  test('publishes drafts, each final segment once, and the whole text at the end', async () => {
    const { host, init, stream, events, ofType } = setup();
    await init();
    stream.push.mockReturnValueOnce([
      { type: 'partial', open: [word('He', 0)], tail: [word('is', 1)] },
    ]);
    stream.push.mockReturnValueOnce([
      { type: 'commit', words: [word('Here.', 0)] },
      { type: 'eou', at: 1, p: 0.9 },
    ]);
    stream.finish.mockReturnValueOnce([{ type: 'commit', words: [word('Bye.', 2)] }]);
    await host.handle({ type: 'START', id: 3, sampleRate: 16_000 });
    await host.handle({ type: 'AUDIO', id: 3, samples: samples() });
    await host.handle({ type: 'AUDIO', id: 3, samples: samples() });
    await host.handle({ type: 'STOP', id: 3 });
    expect(ofType('PARTIAL').map(({ segment }) => segment.text)).toEqual(['He is']);
    expect(ofType('FINAL').map(({ segment }) => [segment.id, segment.text])).toEqual([
      ['0', 'Here.'],
      ['1', 'Bye.'],
    ]);
    expect(ofType('ACK')).toEqual([
      { type: 'ACK', id: 3, samples: 1_600 },
      { type: 'ACK', id: 3, samples: 1_600 },
    ]);
    expect(events.at(-1)).toMatchObject({
      type: 'RESULT',
      transcript: { text: 'Here. Bye.', duration: 0.2 },
    });
    expect(stream.free).toHaveBeenCalledOnce();
  });

  test('ignores audio of a cancelled session', async () => {
    const { host, init, stream, ofType } = setup();
    await init();
    await host.handle({ type: 'START', id: 3, sampleRate: 16_000 });
    await host.handle({ type: 'CANCEL', id: 3 });
    await host.handle({ type: 'AUDIO', id: 3, samples: samples() });
    await host.handle({ type: 'STOP', id: 3 });
    expect(stream.push).not.toHaveBeenCalled();
    expect(stream.free).toHaveBeenCalledOnce();
    expect(ofType('RESULT')).toHaveLength(0);
  });

  test('ends the session when the engine crashes', async () => {
    const { host, init, stream, ofType } = setup();
    await init();
    stream.push.mockImplementationOnce(() => {
      throw new WebAssembly.RuntimeError('unreachable');
    });
    await host.handle({ type: 'START', id: 3, sampleRate: 16_000 });
    await host.handle({ type: 'AUDIO', id: 3, samples: samples() });
    expect(ofType('ERROR')[0]).toMatchObject({
      id: 3,
      error: { code: 'WORKER_FAILED', message: 'unreachable' },
    });
  });
});
