import { TinyASRError, throwIfAborted, toTinyASRError } from '../errors.js';
import { readCached, removeCached, writeCached } from './cache.js';
import type { ModelAsset } from './manifest.js';

/** A download that receives nothing for this long has failed. */
const STALL_TIMEOUT_MS = 30_000;

export interface LoadOptions {
  cache: boolean;
  signal?: AbortSignal;
  onBytes?: (received: number) => void;
}

export interface LoadedAsset {
  /** Decompressed content. */
  bytes: Uint8Array<ArrayBuffer>;
  fromCache: boolean;
}

async function digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new TinyASRError(
      'UNSUPPORTED_BROWSER',
      'Verifying models needs a secure context (HTTPS or localhost)',
    );
  }
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Reads the body into one buffer of the expected size, so a wrong host cannot exhaust memory. */
async function readBody(
  body: ReadableStream<Uint8Array>,
  asset: ModelAsset,
  onBytes: (received: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(asset.bytes);
  const reader = body.getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (received + value.length > bytes.length) {
      await reader.cancel();
      throw integrityError(asset, 'it is larger than expected');
    }
    bytes.set(value, received);
    received += value.length;
    onBytes(received);
  }
  if (received !== bytes.length) throw integrityError(asset, `it ended after ${received} bytes`);
  return bytes;
}

const integrityError = ({ url }: ModelAsset, detail: string): TinyASRError =>
  new TinyASRError(
    'MODEL_INTEGRITY_FAILED',
    `${url} is not the expected file: ${detail}. If you host it yourself, serve .gz files without a Content-Encoding header`,
  );

async function download(asset: ModelAsset, { signal, onBytes }: LoadOptions) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  let timer = setTimeout(abort, STALL_TIMEOUT_MS);
  try {
    const response = await fetch(asset.url, { signal: controller.signal, credentials: 'omit' });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    return await readBody(response.body, asset, (received) => {
      clearTimeout(timer);
      timer = setTimeout(abort, STALL_TIMEOUT_MS);
      onBytes?.(received);
    });
  } catch (cause) {
    throwIfAborted(signal);
    if (cause instanceof TinyASRError) throw cause;
    throw new TinyASRError('MODEL_DOWNLOAD_FAILED', `Could not download ${asset.url}`, { cause });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

async function decompress(
  bytes: Uint8Array<ArrayBuffer>,
  { compression }: ModelAsset,
): Promise<Uint8Array<ArrayBuffer>> {
  if (compression === 'none') return bytes;
  if (typeof DecompressionStream !== 'function') {
    throw new TinyASRError('UNSUPPORTED_BROWSER', 'This browser has no DecompressionStream');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function loadVerified(asset: ModelAsset, options: LoadOptions): Promise<LoadedAsset> {
  throwIfAborted(options.signal);
  const cached = options.cache ? await readCached(asset) : undefined;
  if (cached) {
    if ((await digest(cached)) === asset.sha256) {
      options.onBytes?.(asset.bytes);
      return { bytes: await decompress(cached, asset), fromCache: true };
    }
    await removeCached(asset);
  }
  const bytes = await download(asset, options);
  if ((await digest(bytes)) !== asset.sha256) {
    throw integrityError(asset, 'its SHA-256 digest differs');
  }
  // Without room in the cache the model still runs from memory.
  if (options.cache) await writeCached(asset, bytes);
  return { bytes: await decompress(bytes, asset), fromCache: false };
}

/** Loads one file from the cache or the network, verified. Tabs loading the same file share one download. */
export async function loadAsset(asset: ModelAsset, options: LoadOptions): Promise<LoadedAsset> {
  const locks = options.cache ? globalThis.navigator?.locks : undefined;
  if (!locks) return loadVerified(asset, options);
  try {
    return await locks.request(
      `tinyasr-js:${asset.sha256}`,
      options.signal ? { signal: options.signal } : {},
      () => loadVerified(asset, options),
    );
  } catch (error) {
    throwIfAborted(options.signal);
    throw toTinyASRError(error, 'MODEL_DOWNLOAD_FAILED');
  }
}
