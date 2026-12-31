import { describe, expect, test } from 'vitest';
import { decodeAudio, toWAV } from '../../src/index.js';

const pcm = { samples: new Float32Array([0, 0.5, -1, 2]), sampleRate: 16_000 };

describe('toWAV', () => {
  test('writes 16-bit mono samples and clips loud ones', async () => {
    const blob = toWAV(pcm);
    const view = new DataView(await blob.arrayBuffer());
    const text = (offset: number) => String.fromCharCode(...new Uint8Array(view.buffer, offset, 4));
    expect(blob.type).toBe('audio/wav');
    expect([0, 8, 12, 36].map(text)).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.getUint32(4, true)).toBe(blob.size - 8);
    expect([view.getUint32(24, true), view.getUint32(28, true)]).toEqual([16_000, 32_000]);
    expect([view.getUint16(22, true), view.getUint16(34, true)]).toEqual([1, 16]);
    expect(view.getUint32(40, true)).toBe(8);
    expect([44, 46, 48, 50].map((offset) => view.getInt16(offset, true))).toEqual([
      0, 16_384, -32_767, 32_767,
    ]);
  });

  test('refuses samples that are not numbers', () => {
    const invalid = expect.objectContaining({ code: 'INVALID_ARGUMENT' });
    for (const value of [Number.NaN, Infinity, -Infinity]) {
      expect(() => toWAV({ samples: new Float32Array([0, value]), sampleRate: 16_000 })).toThrow(
        invalid,
      );
    }
    expect(() => toWAV({ samples: new Float32Array(0), sampleRate: 16_000 })).toThrow(invalid);
  });
});

describe('decodeAudio', () => {
  test('returns samples as they are', async () => {
    expect(await decodeAudio(pcm)).toEqual(pcm);
  });

  test('keeps to the limits and to the signal', async () => {
    const long = { samples: new Float32Array(32_000), sampleRate: 16_000 };
    await expect(decodeAudio(long, { limits: { maxDurationSeconds: 1 } })).rejects.toMatchObject({
      code: 'AUDIO_TOO_LARGE',
    });
    await expect(decodeAudio(pcm, { signal: AbortSignal.abort() })).rejects.toMatchObject({
      code: 'ABORTED',
    });
  });
});
