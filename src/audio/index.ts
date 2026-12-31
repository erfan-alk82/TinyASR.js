import { abortable, throwIfAborted } from '../errors.js';
import type { Limits, PCM } from '../types.js';
import { DEFAULT_LIMITS, assertValid, decodeInput } from './decode.js';

const WAV_HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;
const MAX_INT16 = 32_767;

export interface DecodeOptions {
  limits?: Limits;
  signal?: AbortSignal;
}

/**
 * Decodes a file to mono samples, to transcribe it and also draw or play it without decoding it
 * twice. Files come out at 16 kHz, other input at its own rate.
 */
export async function decodeAudio(
  input: Blob | AudioBuffer | PCM,
  { limits, signal }: DecodeOptions = {},
): Promise<PCM> {
  throwIfAborted(signal);
  return abortable(decodeInput(input, { ...DEFAULT_LIMITS, ...limits }), signal);
}

/** Writes mono samples as a 16-bit WAV file. Louder samples than 1 are clipped. */
export function toWAV(pcm: PCM): Blob {
  assertValid(pcm);
  const { samples } = pcm;
  const sampleRate = Math.round(pcm.sampleRate);
  const dataBytes = samples.length * BYTES_PER_SAMPLE;
  const view = new DataView(new ArrayBuffer(WAV_HEADER_BYTES + dataBytes));
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, WAV_HEADER_BYTES - 8 + dataBytes, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); // Size of the format chunk
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * BYTES_PER_SAMPLE, true);
  view.setUint16(32, BYTES_PER_SAMPLE, true);
  view.setUint16(34, BYTES_PER_SAMPLE * 8, true);
  text(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(WAV_HEADER_BYTES + i * BYTES_PER_SAMPLE, Math.round(value * MAX_INT16), true);
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}
