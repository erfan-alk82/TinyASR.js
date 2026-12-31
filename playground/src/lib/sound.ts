import type { PCM, Word } from 'tinyasr-react';

/** Loudness values kept per second of audio: enough to draw, and small for long recordings. */
export const LEVELS_PER_SECOND = 100;
/** Points in the outline of a word, per second of its sound. */
const POINTS_PER_SECOND = 24;
const MIN_POINTS = 5;
/** Recognized words often end a little early; their sound may go on into the pause. */
const TAIL_SECONDS = 0.3;
const MIN_SOUND_SECONDS = 0.05;
/** Raises quiet parts, as ears do. */
const LOUDNESS_POWER = 0.65;
const MIN_THICKNESS = 0.04;

export interface Loudness {
  readonly levels: readonly number[];
  readonly peak: number;
}

/** Collects the loudness of audio that arrives in pieces, and the pieces themselves. */
export class Tape {
  readonly levels: number[] = [];
  readonly #pieces: Float32Array[] = [];
  readonly #maxSeconds: number;
  #sampleRate = 0;
  #samples = 0;
  #sum = 0;
  #summed = 0;
  #peak = 0;

  constructor(maxSeconds: number) {
    this.#maxSeconds = maxSeconds;
  }

  get seconds(): number {
    return this.#sampleRate ? this.#samples / this.#sampleRate : 0;
  }

  get peak(): number {
    return this.#peak;
  }

  push(samples: Float32Array, sampleRate: number): void {
    this.#sampleRate = sampleRate;
    this.#samples += samples.length;
    if (this.seconds <= this.#maxSeconds) this.#pieces.push(samples);
    const size = sampleRate / LEVELS_PER_SECOND;
    for (const value of samples) {
      this.#sum += value * value;
      if (++this.#summed < size) continue;
      const level = Math.sqrt(this.#sum / this.#summed);
      this.levels.push(level);
      this.#peak = Math.max(this.#peak, level);
      this.#sum = this.#summed = 0;
    }
  }

  /** The recording, or undefined when it got too long to keep. */
  toPCM(): PCM | undefined {
    const length = this.#pieces.reduce((sum, piece) => sum + piece.length, 0);
    if (!length || length !== this.#samples) return undefined;
    const samples = new Float32Array(length);
    let offset = 0;
    for (const piece of this.#pieces) {
      samples.set(piece, offset);
      offset += piece.length;
    }
    return { samples, sampleRate: this.#sampleRate };
  }
}

export function measureLoudness({ samples, sampleRate }: PCM): Loudness {
  const tape = new Tape(0);
  tape.push(samples, sampleRate);
  return tape;
}

/** The loudest level in each of `count` equal parts of a time span, 0 to 1. */
function sampleLevels(sound: Loudness, start: number, end: number, count: number): number[] {
  const from = start * LEVELS_PER_SECOND;
  const step = ((end - start) * LEVELS_PER_SECOND) / count;
  return Array.from({ length: count }, (_, i) => {
    const first = Math.floor(from + i * step);
    const last = Math.max(first + 1, Math.ceil(from + (i + 1) * step));
    const loudest = sound.levels.slice(first, last).reduce((max, x) => Math.max(max, x), 0);
    return sound.peak ? (loudest / sound.peak) ** LOUDNESS_POWER : 0;
  });
}

/** A smooth curve through the points, continuing from the current one. */
const curve = (points: readonly (readonly [number, number])[]): string =>
  points
    .map(([x, y], i) => {
      const [nextX, nextY] = points[i + 1] ?? [x, y];
      return `Q${x} ${y.toFixed(3)} ${(x + nextX) / 2} ${((y + nextY) / 2).toFixed(3)}`;
    })
    .join('');

export interface Outline {
  /** An SVG path in a box `width` wide and 2 high. */
  path: string;
  width: number;
}

/** The outline of a stretch of sound, mirrored around the middle and pointed at both ends. */
export function outline(sound: Loudness, start: number, end: number, count?: number): Outline {
  const wanted = count ?? Math.round((end - start) * POINTS_PER_SECOND);
  const levels = sampleLevels(sound, start, end, Math.max(MIN_POINTS, wanted));
  const width = levels.length + 1;
  const heights = levels.map((level) => Math.max(MIN_THICKNESS, level * 0.96));
  const top = heights.map((height, i) => [i + 1, 1 - height] as const);
  const bottom = heights.map((height, i) => [i + 1, 1 + height] as const).reverse();
  return { path: `M0 1${curve(top)}L${width} 1${curve(bottom)}L0 1Z`, width };
}

/** Where the sound of a word ends: at the next word, or a little after the recognized end. */
export const soundEndOf = (word: Word, nextStart: number): number =>
  Math.max(word.start + MIN_SOUND_SECONDS, Math.min(nextStart, word.end + TAIL_SECONDS));
