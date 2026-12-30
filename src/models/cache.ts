import type { ModelAsset } from './manifest.js';

const CACHE_NAME = 'tinyasr-js-models-v1';
/** Entries are keyed by content, so moving a model to another host does not download it again. */
const KEY_PREFIX = 'https://tinyasr-js.invalid/';

const keyOf = (sha256: string): string => KEY_PREFIX + sha256;

/** Cache Storage is missing outside secure contexts and throws in some private modes. */
async function openCache(): Promise<Cache | undefined> {
  try {
    return await globalThis.caches?.open(CACHE_NAME);
  } catch {
    return undefined;
  }
}

export async function readCached({
  sha256,
}: ModelAsset): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const cache = await openCache();
  try {
    const response = await cache?.match(keyOf(sha256));
    return response && new Uint8Array(await response.arrayBuffer());
  } catch {
    return undefined;
  }
}

/** Stores verified bytes. Returns false when the browser has no room; the model still works. */
export async function writeCached(
  { sha256 }: ModelAsset,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  const cache = await openCache();
  if (!cache) return false;
  try {
    const headers = { 'content-length': String(bytes.length) };
    await cache.put(keyOf(sha256), new Response(bytes, { headers }));
    return true;
  } catch {
    return false;
  }
}

export async function removeCached({ sha256 }: ModelAsset): Promise<void> {
  const cache = await openCache();
  await cache?.delete(keyOf(sha256));
}

/** Digests of the cached files. */
export async function cachedDigests(): Promise<ReadonlySet<string>> {
  const cache = await openCache();
  const requests = (await cache?.keys()) ?? [];
  return new Set(requests.map(({ url }) => url.slice(KEY_PREFIX.length)));
}

/** Deletes every cached model. Returns whether there was a cache. */
export async function clearModelCache(): Promise<boolean> {
  return (await globalThis.caches?.delete(CACHE_NAME)) ?? false;
}
