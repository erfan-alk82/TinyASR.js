import { throwIfAborted } from '../errors.js';
import type { Progress } from '../types.js';
import { cachedDigests } from './cache.js';
import { loadAll, storeAsset } from './download.js';
import { loadManifest, resolveModel } from './manifest.js';

export interface DownloadOptions {
  /** A language code, as in `createTinyASR`. */
  language: string;
  /** A model id, when several models know the language. */
  model?: string;
  manifestUrl?: string;
  signal?: AbortSignal;
  onProgress?: (progress: Progress) => void;
}

export interface DownloadSize {
  /** Bytes of the model and the voice detector that every model needs. */
  total: number;
  /** Bytes that are not on this device yet. */
  remaining: number;
}

async function assetsFor({ language, model, manifestUrl, signal }: DownloadOptions) {
  const { asr, vad } = resolveModel(await loadManifest(manifestUrl, signal), language, model);
  return [asr, vad];
}

/** Downloads the files for a language and keeps them for offline use, without starting an engine. */
export async function downloadModel(options: DownloadOptions): Promise<void> {
  const { signal, onProgress } = options;
  throwIfAborted(signal);
  await loadAll(
    await assetsFor(options),
    {
      signal,
      onProgress: (loaded, total) => onProgress?.({ phase: 'download', loaded, total }),
    },
    storeAsset,
  );
}

/** Tells how much there is to download for a language, before doing it. */
export async function getDownloadSize(
  options: Omit<DownloadOptions, 'onProgress'>,
): Promise<DownloadSize> {
  const [assets, digests] = await Promise.all([assetsFor(options), cachedDigests()]);
  const sum = (files: typeof assets) => files.reduce((bytes, file) => bytes + file.bytes, 0);
  return {
    total: sum(assets),
    remaining: sum(assets.filter(({ sha256 }) => !digests.has(sha256))),
  };
}
