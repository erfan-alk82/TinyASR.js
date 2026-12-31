/** The sample rate the engine expects. */
export const ENGINE_SAMPLE_RATE = 16_000;

const MIN_SAMPLE_RATE = 8_000;
const MAX_SAMPLE_RATE = 384_000;
/** Zero crossings of the sinc on each side of its center. */
const LOBES = 16;
/** Share of the output band kept; the rest is the filter's transition band. */
const ROLLOFF = 0.92;

export const isSupportedSampleRate = (rate: number): boolean =>
  Number.isFinite(rate) && rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE;

const sinc = (x: number): number => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

/** A Blackman-windowed low-pass filter at distance `x`, in input samples, from its center. */
function lowPass(x: number, cutoff: number, halfWidth: number): number {
  if (Math.abs(x) >= halfWidth) return 0;
  const phase = (Math.PI * x) / halfWidth;
  const window = 0.42 + 0.5 * Math.cos(phase) + 0.08 * Math.cos(2 * phase);
  return cutoff * sinc(cutoff * x) * window;
}

/**
 * Windowed-sinc resampler to 16 kHz that keeps its phase between chunks: feeding a signal in pieces
 * gives the same samples as feeding it at once.
 *
 * Output sample n lies at input position n * rate / 16000. Both rates are whole numbers, so only a
 * few different fractions occur (one at 48 kHz, 160 at 44.1 kHz) and each needs its filter once.
 */
export class Resampler {
  readonly #rate: number;
  readonly #cutoff: number;
  readonly #halfWidth: number;
  /** Filters by the remainder of n * rate / 16000. */
  readonly #filters = new Map<number, Float32Array>();
  /** Input not fully used yet, starting at absolute input index #origin. */
  #tail: Float32Array;
  #origin: number;
  #received = 0;
  #produced = 0;

  constructor(inputRate: number) {
    if (!isSupportedSampleRate(inputRate)) {
      throw new RangeError(`Unsupported sample rate: ${inputRate}`);
    }
    this.#rate = Math.round(inputRate);
    this.#cutoff = Math.min(1, ENGINE_SAMPLE_RATE / this.#rate) * ROLLOFF;
    this.#halfWidth = Math.ceil(LOBES / this.#cutoff);
    // Silence before the first sample, so the first outputs have a full window.
    this.#tail = new Float32Array(this.#halfWidth);
    this.#origin = -this.#halfWidth;
  }

  /** Returns every output sample that the input so far determines. */
  push(chunk: Float32Array): Float32Array {
    if (this.#rate === ENGINE_SAMPLE_RATE) return chunk;
    this.#received += chunk.length;
    return this.#consume(chunk, this.#received - this.#halfWidth);
  }

  /** Returns the remaining samples. The resampler must not be used afterwards. */
  flush(): Float32Array {
    if (this.#rate === ENGINE_SAMPLE_RATE) return new Float32Array(0);
    return this.#consume(new Float32Array(this.#halfWidth + 1), this.#received);
  }

  /** Produces the output samples that lie before input position `limit`. */
  #consume(chunk: Float32Array, limit: number): Float32Array {
    const input = new Float32Array(this.#tail.length + chunk.length);
    input.set(this.#tail);
    input.set(chunk, this.#tail.length);

    const total = Math.ceil((limit * ENGINE_SAMPLE_RATE) / this.#rate);
    const output = new Float32Array(Math.max(0, total - this.#produced));
    for (let i = 0; i < output.length; i++) {
      const position = (this.#produced + i) * this.#rate;
      const remainder = position % ENGINE_SAMPLE_RATE;
      const start = (position - remainder) / ENGINE_SAMPLE_RATE - this.#halfWidth + 1;
      output[i] = dot(input, start - this.#origin, this.#filterFor(remainder));
    }
    this.#produced += output.length;

    const next = Math.floor((this.#produced * this.#rate) / ENGINE_SAMPLE_RATE) - this.#halfWidth;
    const used = Math.min(input.length, Math.max(0, next - this.#origin));
    this.#tail = input.slice(used);
    this.#origin += used;
    return output;
  }

  #filterFor(remainder: number): Float32Array {
    const known = this.#filters.get(remainder);
    if (known) return known;
    const center = this.#halfWidth - 1 + remainder / ENGINE_SAMPLE_RATE;
    const filter = Float32Array.from({ length: 2 * this.#halfWidth }, (_, i) =>
      lowPass(i - center, this.#cutoff, this.#halfWidth),
    );
    this.#filters.set(remainder, filter);
    return filter;
  }
}

/** The hot loop: about 100 products for every output sample, so no callbacks here. */
function dot(input: Float32Array, start: number, filter: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < filter.length; i++) sum += input[start + i]! * filter[i]!;
  return sum;
}

/** Averages channels into one. */
export function downmix(channels: readonly Float32Array[]): Float32Array {
  const [first, ...rest] = channels;
  if (!first) return new Float32Array(0);
  if (!rest.length) return first;
  const mixed = first.slice();
  for (const channel of rest) {
    const length = Math.min(mixed.length, channel.length);
    for (let i = 0; i < length; i++) mixed[i]! += channel[i]!;
  }
  for (let i = 0; i < mixed.length; i++) mixed[i]! /= channels.length;
  return mixed;
}
