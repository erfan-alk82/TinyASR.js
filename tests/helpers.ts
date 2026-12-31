import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import type { ResolvedAsset } from '../src/models/manifest.js';

export const sha256 = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/** An asset with the given bytes, and the body a host would send for it. */
export function makeAsset(name: string, content: string | Uint8Array) {
  const isText = typeof content === 'string';
  const body = new Uint8Array(isText ? gzipSync(content) : content);
  const asset: ResolvedAsset = {
    url: `https://models.test/${name}`,
    mirrors: [],
    bytes: body.length,
    sha256: sha256(body),
    compression: isText ? 'gzip' : 'none',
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
