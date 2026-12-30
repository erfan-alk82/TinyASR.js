import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { openMicrophone } from '../../src/audio/capture.js';

const track = { stop: vi.fn(), onended: null as null | (() => void), readyState: 'live' };
const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
const close = vi.fn(async () => undefined);
const source = { connect: vi.fn(), disconnect: vi.fn() };
const getUserMedia = vi.fn();
let port: {
  onmessage: null | ((event: { data: Float32Array | null }) => void);
  postMessage: () => void;
};

beforeEach(() => {
  getUserMedia.mockResolvedValue(stream);
  port = { onmessage: null, postMessage: () => port.onmessage?.({ data: null }) };
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = port;
    },
  );
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running';
      sampleRate = 48_000;
      audioWorklet = { addModule: async () => undefined };
      close = close;
      resume = async () => undefined;
      createMediaStreamSource = () => source;
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('openMicrophone', () => {
  test('asks for audio only, delivers samples, flushes and releases everything', async () => {
    const [onSamples, onLost] = [vi.fn(), vi.fn()];
    const capture = await openMicrophone('worklet.js');
    capture.start({ onSamples, onLost });
    const samples = new Float32Array(4);
    port.onmessage!({ data: samples });
    track.onended!();
    await capture.stop();
    expect(getUserMedia.mock.calls[0]![0]).not.toHaveProperty('video');
    expect(capture.sampleRate).toBe(48_000);
    expect(onSamples).toHaveBeenCalledExactlyOnceWith(samples);
    expect(onLost).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalled();
    expect(track.onended).toBeNull();
    expect(close).toHaveBeenCalled();
  });

  test('release does not wait', async () => {
    const capture = await openMicrophone('worklet.js');
    capture.release();
    expect(source.disconnect).toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalled();
  });

  test('an abort ends the wait for an unanswered prompt; a late grant is released', async () => {
    const controller = new AbortController();
    let allow: (value: unknown) => void = () => undefined;
    getUserMedia.mockReturnValueOnce(
      new Promise((resolve) => {
        allow = resolve;
      }),
    );
    const opening = openMicrophone('w.js', controller.signal);
    controller.abort();
    await expect(opening).rejects.toMatchObject({ code: 'ABORTED' });
    allow(stream);
    await vi.waitFor(() => expect(track.stop).toHaveBeenCalledOnce());
  });

  test('notices a microphone unplugged during the set-up', async () => {
    const capture = await openMicrophone('w.js');
    track.readyState = 'ended';
    const onLost = vi.fn();
    capture.start({ onSamples: vi.fn(), onLost });
    await vi.waitFor(() => expect(onLost).toHaveBeenCalledOnce());
    track.readyState = 'live';
  });

  test('releases a microphone granted after an abort', async () => {
    const controller = new AbortController();
    getUserMedia.mockImplementationOnce(async () => {
      controller.abort();
      return stream;
    });
    await expect(openMicrophone('w.js', controller.signal)).rejects.toMatchObject({
      code: 'ABORTED',
    });
    expect(track.stop).toHaveBeenCalledOnce();
  });

  test.each([
    ['NotAllowedError', 'MIC_PERMISSION_DENIED'],
    ['NotFoundError', 'MIC_UNAVAILABLE'],
  ])('maps %s to %s', async (name, code) => {
    getUserMedia.mockRejectedValueOnce(new DOMException('no', name));
    await expect(openMicrophone('w.js')).rejects.toMatchObject({ code });
  });

  test('explains a missing API', async () => {
    vi.stubGlobal('navigator', {});
    await expect(openMicrophone('w.js')).rejects.toMatchObject({ code: 'UNSUPPORTED_BROWSER' });
  });
});
