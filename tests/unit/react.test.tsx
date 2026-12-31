// @vitest-environment jsdom
import { act, cleanup, render as renderComponent, renderHook } from '@testing-library/react';
import { StrictMode, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { TinyASRError } from '../../src/errors.js';
import { useTinyASR } from '../../src/react/index.js';
import type { Options, StreamOptions, TinyASR, Transcript } from '../../src/types.js';

const mocks = vi.hoisted(() => ({ createTinyASR: vi.fn() }));
vi.mock('../../src/engine.js', () => mocks);

const info = {
  modelId: 'fa',
  language: 'fa',
  engineVersion: 10,
  runtime: 'simd' as const,
  fromCache: true,
};
const segments = [{ id: '0', text: 'سلام' }];
const transcript: Transcript = { text: 'سلام', language: 'fa', duration: 1, segments };

function fakeEngine() {
  let stream: StreamOptions = {};
  const session = { stop: vi.fn(async () => transcript), cancel: vi.fn(async () => undefined) };
  const engine = {
    info,
    transcribe: vi.fn<TinyASR['transcribe']>(async () => transcript),
    startMicrophone: vi.fn(async (options: StreamOptions = {}) => {
      stream = options;
      return session;
    }),
    dispose: vi.fn(async () => undefined),
  };
  return { engine, session, stream: () => stream };
}
let fake = fakeEngine();

const render = (language = 'fa') =>
  renderHook((props: { language: string }) => useTinyASR(props), {
    initialProps: { language },
    wrapper: StrictMode,
  });

beforeEach(() => {
  fake = fakeEngine();
  mocks.createTinyASR.mockImplementation(async () => fake.engine);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('useTinyASR', () => {
  test('does nothing until asked, then loads once', async () => {
    const { result } = render();
    expect(result.current.status).toBe('idle');
    expect(mocks.createTinyASR).not.toHaveBeenCalled();
    await act(() => Promise.all([result.current.load(), result.current.load()]));
    expect(result.current).toMatchObject({ status: 'ready', info });
    expect(mocks.createTinyASR).toHaveBeenCalledOnce();
  });

  test('records: draft, final text, transcript', async () => {
    const { result } = render();
    await act(() => result.current.start());
    expect(result.current.status).toBe('recording');
    act(() => fake.stream().onPartial!({ id: '0', text: 'سل' }));
    expect(result.current).toMatchObject({ partial: 'سل', text: '' });
    act(() => fake.stream().onFinal!(segments[0]!));
    expect(result.current).toMatchObject({ partial: '', text: 'سلام', segments });
    await act(() => result.current.stop());
    expect(result.current).toMatchObject({ status: 'ready', transcript });
  });

  test('ignores rapid repeated clicks', async () => {
    const { result } = render();
    await act(() => Promise.all([result.current.start(), result.current.start()]));
    await act(() => result.current.start());
    expect(fake.engine.startMicrophone).toHaveBeenCalledOnce();
    await act(() => Promise.all([result.current.stop(), result.current.stop()]));
    expect(fake.session.stop).toHaveBeenCalledOnce();
  });

  test('transcribes a file', async () => {
    const { result } = render();
    const file = new Blob(['x']);
    await act(() => result.current.transcribe(file));
    expect(fake.engine.transcribe.mock.calls[0]![0]).toBe(file);
    expect(result.current).toMatchObject({ status: 'ready', text: 'سلام', transcript });
  });

  test('shows the segments of a file while the rest is being recognized', async () => {
    const { result } = render();
    let finish: (value: Transcript) => void = () => undefined;
    fake.engine.transcribe.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    await act(async () => void result.current.transcribe(new Blob(['x'])));
    act(() => fake.engine.transcribe.mock.calls[0]![1]!.onSegment!(segments[0]!));
    expect(result.current).toMatchObject({ status: 'processing', text: 'سلام', segments });
    expect(result.current.transcript).toBeUndefined();
    await act(async () => finish(transcript));
    expect(result.current).toMatchObject({ status: 'ready', segments, transcript });
  });

  test('passes microphone audio on', async () => {
    const { result } = render();
    const onAudio = vi.fn();
    await act(() => result.current.start({ onAudio }));
    expect(fake.stream().onAudio).toBe(onAudio);
  });

  test('a denied microphone keeps the engine; a crash does not', async () => {
    const { result } = render();
    fake.engine.startMicrophone.mockRejectedValueOnce(
      new TinyASRError('MIC_PERMISSION_DENIED', 'no'),
    );
    await act(() => result.current.start());
    expect(result.current).toMatchObject({
      status: 'ready',
      error: { code: 'MIC_PERMISSION_DENIED' },
    });
    await act(() => result.current.start());
    expect(result.current.error).toBeUndefined();
    act(() => fake.stream().onError!(new TinyASRError('WORKER_FAILED', 'crash')));
    expect(result.current).toMatchObject({ status: 'error', error: { code: 'WORKER_FAILED' } });
    expect(result.current.info).toBeUndefined();
    expect(fake.engine.dispose).toHaveBeenCalledOnce();
    await act(() => result.current.load());
    expect(result.current).toMatchObject({ status: 'ready', error: undefined });
  });

  test('shows a failed download', async () => {
    mocks.createTinyASR.mockRejectedValueOnce(new Error('offline'));
    const { result } = render();
    await act(() => result.current.transcribe(new Blob(['x'])));
    expect(result.current).toMatchObject({ status: 'error', error: { message: 'offline' } });
  });

  test('cancels loading and disposes an engine that arrives late', async () => {
    let finish: (engine: unknown) => void = () => undefined;
    mocks.createTinyASR.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { result } = render();
    let loading: Promise<boolean> | undefined;
    act(() => {
      loading = result.current.load();
    });
    const { onProgress, signal } = mocks.createTinyASR.mock.calls[0]![0] as Options;
    act(() => onProgress!({ phase: 'download', loaded: 1 }));
    expect(result.current).toMatchObject({ status: 'loading', progress: { loaded: 1 } });
    await act(() => result.current.cancel());
    expect(result.current).toMatchObject({ status: 'idle', progress: undefined });
    expect(signal!.aborted).toBe(true);
    await act(async () => {
      finish(fake.engine);
      await loading;
    });
    expect(result.current.status).toBe('idle');
    expect(fake.engine.dispose).toHaveBeenCalledOnce();
  });

  test('cancels a recording and keeps the engine', async () => {
    const { result } = render();
    await act(() => result.current.start());
    await act(() => result.current.cancel());
    expect(fake.stream().signal!.aborted).toBe(true);
    expect(result.current.status).toBe('ready');
    act(() => fake.stream().onFinal!(segments[0]!));
    expect(result.current.text).toBe('');
  });

  test('changing the language or unmounting disposes the engine', async () => {
    const { result, rerender, unmount } = render();
    await act(() => result.current.load());
    rerender({ language: 'fa' });
    expect(result.current.status).toBe('ready');
    rerender({ language: 'en' });
    expect(result.current.status).toBe('idle');
    expect(fake.engine.dispose).toHaveBeenCalledOnce();
    await act(() => result.current.start());
    unmount();
    expect(fake.stream().signal!.aborted).toBe(true);
    expect(fake.engine.dispose).toHaveBeenCalledTimes(2);
  });

  test('does nothing after unmounting, so no engine or microphone is left behind', async () => {
    const { result, unmount } = render();
    unmount();
    expect(await result.current.load()).toBe(false);
    await result.current.start();
    expect(mocks.createTinyASR).not.toHaveBeenCalled();
  });

  test('can be loaded by the effect of a child component', async () => {
    const Child = ({ load }: { load: () => Promise<boolean> }) => {
      useEffect(() => void load(), [load]);
      return null;
    };
    const Parent = () => {
      const asr = useTinyASR({ language: 'fa' });
      return (
        <p>
          {asr.status}
          <Child load={asr.load} />
        </p>
      );
    };
    const { findByText } = renderComponent(<Parent />, { wrapper: StrictMode });
    expect(await findByText('ready')).toBeDefined();
  });
});
