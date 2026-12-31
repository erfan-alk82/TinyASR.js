import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { detectLanguage } from '../../src/index.js';
import type { Command, WorkerEvent } from '../../src/worker/protocol.js';

type Detect = Extract<Command, { type: 'DETECT' }>;

/** MOCK worker: answers DETECT with `reply`. */
class FakeWorker {
  static last: FakeWorker;
  static reply: (id: number) => WorkerEvent | undefined;
  onmessage: ((event: { data: WorkerEvent }) => void) | null = null;
  commands: Command[] = [];
  terminate = vi.fn();
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(command: Command) {
    this.commands.push(command);
    if (command.type !== 'DETECT') return;
    const event = FakeWorker.reply(command.id);
    if (event) queueMicrotask(() => this.onmessage?.({ data: event }));
  }
}

const detected = { language: 'fa', confidence: 0.9 };
const pcm = (seconds = 1) => ({ samples: new Float32Array(16_000 * seconds), sampleRate: 16_000 });
const sent = () => FakeWorker.last.commands[0] as Detect;

beforeEach(() => {
  FakeWorker.last = undefined as never;
  FakeWorker.reply = (id) => ({ type: 'DETECTED', id, detected });
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('isSecureContext', true);
});
afterEach(() => vi.unstubAllGlobals());

test('chooses among all languages by default, from a copy, and ends its worker', async () => {
  const input = pcm(90);
  expect(await detectLanguage(input)).toEqual(detected);
  expect(sent().config.languages.length).toBeGreaterThan(80);
  expect(sent().config.samples).toHaveLength(90 * 16_000);
  expect(input.samples).toHaveLength(90 * 16_000);
  expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();
});

test('chooses among the given languages', async () => {
  await detectLanguage(pcm(), { languages: ['en', 'fa'], cache: false });
  expect(sent().config).toMatchObject({ languages: ['en', 'fa'], cache: false });
  await expect(detectLanguage(pcm(), { languages: [] })).rejects.toMatchObject({
    code: 'INVALID_ARGUMENT',
  });
});

test('returns undefined when nobody speaks', async () => {
  FakeWorker.reply = (id) => ({ type: 'DETECTED', id, detected: null });
  expect(await detectLanguage(pcm())).toBeUndefined();
});

test('reports failures and aborts, and ends its worker', async () => {
  const error = { code: 'MODEL_DOWNLOAD_FAILED' as const, message: 'offline' };
  FakeWorker.reply = (id) => ({ type: 'ERROR', id, error });
  await expect(detectLanguage(pcm())).rejects.toMatchObject(error);
  expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();

  FakeWorker.reply = () => undefined;
  const controller = new AbortController();
  FakeWorker.last = undefined as never;
  const detecting = detectLanguage(pcm(), { signal: controller.signal });
  await vi.waitFor(() => expect(FakeWorker.last?.commands).toHaveLength(1));
  controller.abort();
  await expect(detecting).rejects.toMatchObject({ code: 'ABORTED' });
  expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();
});
