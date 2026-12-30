import { describe, expect, test } from 'vitest';
import { ENGINE_SAMPLE_RATE, Resampler, downmix } from '../../src/audio/resample.js';
import { sine } from '../helpers.js';

const concat = (parts: Float32Array[]) => Float32Array.from(parts.flatMap((part) => [...part]));
const peak = (samples: Float32Array) => samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0);

function resample(input: Float32Array, rate: number, chunk = input.length): Float32Array {
  const resampler = new Resampler(rate);
  const parts: Float32Array[] = [];
  for (let i = 0; i < input.length; i += chunk)
    parts.push(resampler.push(input.subarray(i, i + chunk)));
  return concat([...parts, resampler.flush()]);
}

describe('Resampler', () => {
  test.each([8_000, 22_050, 44_100, 48_000, 96_000])(
    'converts a tone from %i Hz without shifting or scaling it',
    (rate) => {
      const output = resample(sine(440, rate, 0.5), rate);
      const expected = sine(440, ENGINE_SAMPLE_RATE, 0.5);
      expect(output.length).toBe(expected.length);
      // The edges fade in and out with the filter window.
      const error = output.slice(400, -400).map((value, i) => value - expected[i + 400]!);
      expect(peak(error)).toBeLessThan(0.005);
    },
  );

  test.each([1, 7, 128, 2_048])('gives the same samples when fed in chunks of %i', (chunk) => {
    const input = sine(700, 44_100, 0.1);
    expect(resample(input, 44_100, chunk)).toEqual(resample(input, 44_100));
  });

  test('removes frequencies above the output band instead of folding them back', () => {
    const output = resample(sine(11_000, 48_000, 0.2), 48_000);
    expect(peak(output.slice(400, -400))).toBeLessThan(0.002);
  });

  test('passes audio at the engine rate through unchanged', () => {
    const input = sine(300, ENGINE_SAMPLE_RATE, 0.05);
    expect(resample(input, ENGINE_SAMPLE_RATE, 100)).toEqual(input);
  });

  test.each([0, -1, Number.NaN, 1_000_000])('rejects the sample rate %d', (rate) => {
    expect(() => new Resampler(rate)).toThrow(RangeError);
  });
});

describe('downmix', () => {
  test('averages channels', () => {
    expect([...downmix([new Float32Array([1, 0]), new Float32Array([0, -1])])]).toEqual([
      0.5, -0.5,
    ]);
  });

  test('handles zero and one channel', () => {
    const mono = new Float32Array([0.25]);
    expect(downmix([])).toHaveLength(0);
    expect(downmix([mono])).toBe(mono);
  });
});
