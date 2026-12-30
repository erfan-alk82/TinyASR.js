/** The sample rate the engine expects. */
export const ENGINE_SAMPLE_RATE = 16_000;

const MIN_SAMPLE_RATE = 8_000;
const MAX_SAMPLE_RATE = 384_000;
/** Zero crossings of the sinc on each side of its center. */
const LOBES = 16;
/** Kernel steps per input sample; values between steps are interpolated. */
const TABLE_STEPS = 256;
/** Share of the output band kept; the rest is the filter's transition band. */
const ROLLOFF = 0.92;

export const isSupportedSampleRate = (rate: number): boolean =>
  Number.isFinite(rate) && rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE;

const sinc = (x: number): number => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

/** Right half of a Blackman-windowed low-pass kernel, sampled at TABLE_STEPS per input sample. */
function buildKernel(cutoff: number, halfWidth: number): Float32Array {
  return Float32Array.from({ length: halfWidth * TABLE_STEPS + 2 }, (_, i) => {
    const x = i / TABLE_STEPS;
    if (x >= halfWidth) return 0;
    const phase = (Math.PI * x) / halfWidth;
    const window = 0.42 + 0.5 * Math.cos(phase) + 0.08 * Math.cos(2 * phase);
    return cutoff * sinc(cutoff * x) * window;
  });
}

/**
 * Windowed-sinc resampler to 16 kHz that keeps its phase between chunks: feeding a signal in pieces
 * gives the same samples as feeding it at once.
 */
export class Resampler {
  readonly #step: number;
  readonly #halfWidth: number;
  readonly #kernel: Float32Array;
  /** Input not fully used yet, starting at absolute input index #origin. */
  #tail: Float32Array;
  #origin: number;
  #received = 0;
  #produced = 0;

  constructor(inputRate: number) {
    if (!isSupportedSampleRate(inputRate)) {
      throw new RangeError(`Unsupported sample rate: ${inputRate}`);
    }
    this.#step = inputRate / ENGINE_SAMPLE_RATE;
    const cutoff = Math.min(1, 1 / this.#step) * ROLLOFF;
    this.#halfWidth = Math.ceil(LOBES / cutoff);
    this.#kernel = buildKernel(cutoff, this.#halfWidth);
    // Silence before the first sample, so the first outputs have a full window.
    this.#tail = new Float32Array(this.#halfWidth);
    this.#origin = -this.#halfWidth;
  }

  /** Returns every output sample that the input so far determines. */
  push(chunk: Float32Array): Float32Array {
    if (this.#step === 1) return chunk;
    this.#received += chunk.length;
    return this.#consume(chunk, this.#received - this.#halfWidth);
  }

  /** Returns the remaining samples. The resampler must not be used afterwards. */
  flush(): Float32Array {
    if (this.#step === 1) return new Float32Array(0);
    return this.#consume(new Float32Array(this.#halfWidth + 1), this.#received);
  }

  #consume(chunk: Float32Array, limit: number): Float32Array {
    const input = new Float32Array(this.#tail.length + chunk.length);
    input.set(this.#tail);
    input.set(chunk, this.#tail.length);

    const count = Math.max(0, Math.ceil(limit / this.#step) - this.#produced);
    const first = this.#produced;
    const output = Float32Array.from({ length: count }, (_, i) =>
      this.#interpolate(input, (first + i) * this.#step - this.#origin),
    );
    this.#produced += count;

    const nextStart = Math.floor(this.#produced * this.#step) - this.#halfWidth;
    const used = Math.min(input.length, Math.max(0, nextStart - this.#origin));
    this.#tail = input.slice(used);
    this.#origin += used;
    return output;
  }

  #interpolate(input: Float32Array, center: number): number {
    const from = Math.max(0, Math.ceil(center - this.#halfWidth));
    const to = Math.min(input.length - 1, Math.floor(center + this.#halfWidth));
    let sum = 0;
    for (let i = from; i <= to; i++) {
      const position = Math.abs(i - center) * TABLE_STEPS;
      const index = Math.floor(position);
      const low = this.#kernel[index]!;
      sum += input[i]! * (low + (this.#kernel[index + 1]! - low) * (position - index));
    }
    return sum;
  }
}

/** Averages channels into one. */
export function downmix(channels: readonly Float32Array[]): Float32Array {
  const [first, ...rest] = channels;
  if (!first) return new Float32Array(0);
  if (!rest.length) return first;
  return first.map((value, i) => {
    let sum = value;
    for (const channel of rest) sum += channel[i] ?? 0;
    return sum / channels.length;
  });
}
