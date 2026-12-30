import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import type { ModelAsset } from '../src/models/manifest.js';

export const sha256 = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/** A gzipped asset and its manifest entry. */
export function makeAsset(
  name: string,
  content: string,
): { asset: ModelAsset; body: Uint8Array<ArrayBuffer> } {
  const body = new Uint8Array(gzipSync(content));
  const asset: ModelAsset = {
    url: `https://models.test/${name}.gz`,
    bytes: body.length,
    sha256: sha256(body),
    compression: 'gzip',
  };
  return { asset, body };
}

export const sine = (frequency: number, sampleRate: number, seconds: number): Float32Array =>
  Float32Array.from({ length: Math.round(sampleRate * seconds) }, (_, i) =>
    Math.sin((2 * Math.PI * frequency * i) / sampleRate),
  );

/** Samples of a 16-bit mono WAV file with a 44-byte header. */
export async function readWav(url: URL): Promise<Float32Array<ArrayBuffer>> {
  const file = await readFile(url);
  const pcm = new Int16Array(
    file.buffer.slice(file.byteOffset + 44, file.byteOffset + file.length),
  );
  return Float32Array.from(pcm, (value) => value / 32_768);
}

/** An in-memory Cache Storage with the operations the library uses. */
export function createFakeCaches() {
  const stores = new Map<string, Map<string, Uint8Array<ArrayBuffer>>>();
  const open = async (name: string) => {
    const entries = stores.get(name) ?? new Map<string, Uint8Array<ArrayBuffer>>();
    stores.set(name, entries);
    return {
      match: async (key: string) => {
        const bytes = entries.get(key);
        return bytes && new Response(bytes);
      },
      put: async (key: string, response: Response) => {
        entries.set(key, new Uint8Array(await response.arrayBuffer()));
      },
      delete: async (key: string) => entries.delete(key),
      keys: async () => [...entries.keys()].map((url) => ({ url })),
    };
  };
  return { stores, open, delete: async (name: string) => stores.delete(name) };
}
