import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Engine, StreamEvent } from '../../src/wasm/adapter.js';
import { InferenceHost } from '../../src/worker/host.js';
import { PROTOCOL_VERSION } from '../../src/worker/protocol.js';
import type { InitConfig, WorkerEvent } from '../../src/worker/protocol.js';
import { makeAsset } from '../helpers.js';

// MOCK engine: no recognition happens here. tests/integration uses the real one.
const mocks = vi.hoisted(() => ({ createEngine: vi.fn() }));
vi.mock('../../src/wasm/adapter.js', () => mocks);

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
