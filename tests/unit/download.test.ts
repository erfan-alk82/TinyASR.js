import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cachedDigests, clearModelCache } from '../../src/models/cache.js';
import { loadAsset } from '../../src/models/download.js';
import { listModels } from '../../src/models/list.js';
import { createFakeCaches, makeAsset } from '../helpers.js';

const { asset, body } = makeAsset('model', 'model weights');
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
let fakeCaches = createFakeCaches();
const serve = (response: () => Response | Promise<Response>) => {
  const fetch = vi.fn(async () => response());
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
/** Grants one lock at a time, whatever its name. Node.js has the real API only from version 24. */
const createFakeLocks = () => {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request: (_name: string, _options: LockOptions, callback: () => Promise<unknown>) => {
      const result = last.then(callback);
      last = result.catch(() => undefined);
      return result;
    },
  };
};

beforeEach(() => {
  fakeCaches = createFakeCaches();
  vi.stubGlobal('caches', fakeCaches);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('loadAsset', () => {
  test('downloads, verifies and decompresses, then reuses the cache', async () => {
    const fetch = serve(() => new Response(body));
    const onBytes = vi.fn();
    const first = await loadAsset(asset, { cache: true, onBytes });
    const second = await loadAsset(asset, { cache: true });
    expect(text(first.bytes)).toBe('model weights');
    expect(first.fromCache).toBe(false);
    expect(onBytes).toHaveBeenLastCalledWith(asset.bytes);
    expect(text(second.bytes)).toBe('model weights');
    expect(second.fromCache).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
  });

  test('shares one download between simultaneous loads', async () => {
    vi.stubGlobal('navigator', { locks: createFakeLocks() });
    const fetch = serve(() => new Response(body));
    await Promise.all([loadAsset(asset, { cache: true }), loadAsset(asset, { cache: true })]);
    expect(fetch).toHaveBeenCalledOnce();
  });

  test('loads without the Web Locks API', async () => {
    vi.stubGlobal('navigator', {});
    serve(() => new Response(body));
    const loads = [loadAsset(asset, { cache: true }), loadAsset(asset, { cache: true })];
    const results = await Promise.all(loads);
    expect(results.map(({ bytes }) => text(bytes))).toEqual(['model weights', 'model weights']);
  });

  test('replaces a corrupt cache entry', async () => {
    const fetch = serve(() => new Response(body));
    await loadAsset(asset, { cache: true });
    for (const store of fakeCaches.stores.values()) {
      for (const key of store.keys()) store.set(key, new Uint8Array([1, 2, 3]));
    }
    const { bytes, fromCache } = await loadAsset(asset, { cache: true });
    expect(text(bytes)).toBe('model weights');
    expect(fromCache).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('does not touch the cache when told not to', async () => {
    serve(() => new Response(body));
    await loadAsset(asset, { cache: false });
    expect(await cachedDigests()).toEqual(new Set());
  });

  test('continues in memory when storage is full or forbidden', async () => {
    serve(() => new Response(body));
    const full = async () => Promise.reject(new DOMException('full', 'QuotaExceededError'));
    vi.stubGlobal('caches', { open: async () => ({ match: full, put: full }) });
    expect((await loadAsset(asset, { cache: true })).fromCache).toBe(false);
    vi.stubGlobal('caches', { open: full });
    expect((await loadAsset(asset, { cache: true })).fromCache).toBe(false);
  });

  test.each([
    ['altered bytes', () => new Uint8Array(body).fill(1, -8)],
    ['a truncated file', () => body.slice(0, -1)],
    ['a larger file', () => new Uint8Array([...body, 0])],
  ])('rejects %s and caches nothing', async (_, bytes) => {
    serve(() => new Response(bytes()));
    await expect(loadAsset(asset, { cache: true })).rejects.toMatchObject({
      code: 'MODEL_INTEGRITY_FAILED',
    });
    expect(await cachedDigests()).toEqual(new Set());
  });

  test('reports HTTP and network errors', async () => {
    serve(() => new Response('', { status: 503 }));
    await expect(loadAsset(asset, { cache: false })).rejects.toMatchObject({
      code: 'MODEL_DOWNLOAD_FAILED',
    });
    serve(() => Promise.reject(new TypeError('offline')));
    await expect(loadAsset(asset, { cache: true })).rejects.toMatchObject({
      code: 'MODEL_DOWNLOAD_FAILED',
    });
  });

  test('gives up on a stalled connection', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      (_: string, { signal }: RequestInit) =>
        new Promise((_resolve, reject) =>
          signal!.addEventListener('abort', () => reject(new Error('stalled'))),
        ),
    );
    const failure = expect(loadAsset(asset, { cache: false })).rejects.toMatchObject({
      code: 'MODEL_DOWNLOAD_FAILED',
    });
    await vi.advanceTimersByTimeAsync(30_000);
    await failure;
  });

  test.each([true, false])('stops when aborted (cache: %s)', async (cache) => {
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      (_: string, { signal }: RequestInit) =>
        new Promise((_resolve, reject) => {
          signal!.addEventListener('abort', () => reject(new Error('stopped')));
          controller.abort();
        }),
    );
    await expect(loadAsset(asset, { cache, signal: controller.signal })).rejects.toMatchObject({
      code: 'ABORTED',
    });
    await expect(loadAsset(asset, { cache, signal: controller.signal })).rejects.toMatchObject({
      code: 'ABORTED',
    });
  });

  test('explains missing browser features', async () => {
    serve(() => new Response(body));
    vi.stubGlobal('DecompressionStream', undefined);
    await expect(loadAsset(asset, { cache: false })).rejects.toMatchObject({
      code: 'UNSUPPORTED_BROWSER',
    });
    vi.stubGlobal('crypto', {});
    await expect(loadAsset(asset, { cache: false })).rejects.toThrow(/secure context/);
  });

  test('accepts files that are not compressed', async () => {
    serve(() => new Response(body));
    const { bytes } = await loadAsset({ ...asset, compression: 'none' }, { cache: false });
    expect(bytes).toEqual(body);
  });
});

describe('cache inspection', () => {
  test('lists models with their languages and cache state', async () => {
    const manifest = {
      schemaVersion: 1,
      engineAbi: 10,
      license: 'x',
      defaults: { en: 'b' },
      vad: asset,
      models: [
        { id: 'a', languages: ['en', 'fa'], file: asset },
        { id: 'b', languages: ['en'], file: { ...asset, sha256: 'b'.repeat(64) } },
      ],
    };
    serve(() => new Response(body));
    await loadAsset(asset, { cache: true });
    serve(() => Response.json(manifest));
    const manifestUrl = 'https://models.test/manifest.json';
    expect(await listModels({ manifestUrl })).toEqual([
      { id: 'a', languages: ['en', 'fa'], defaultFor: ['fa'], bytes: asset.bytes, cached: true },
      { id: 'b', languages: ['en'], defaultFor: ['en'], bytes: asset.bytes, cached: false },
    ]);
    expect(await clearModelCache()).toBe(true);
    expect((await listModels({ manifestUrl }))[0]!.cached).toBe(false);
  });

  test('works without Cache Storage', async () => {
    vi.stubGlobal('caches', undefined);
    expect(await clearModelCache()).toBe(false);
    expect((await listModels()).every(({ cached }) => !cached)).toBe(true);
  });
});
