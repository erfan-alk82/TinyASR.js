import { cachedDigests } from './cache.js';
import { loadManifest } from './manifest.js';

export interface ModelInfo {
  id: string;
  languages: readonly string[];
  /** Languages this model is the default choice for. */
  defaultFor: readonly string[];
  /** Download size, without the 2 MB voice detector shared by all models. */
  bytes: number;
  cached: boolean;
}

export interface ListModelsOptions {
  manifestUrl?: string;
}

/** The models of a manifest, and whether each is already on this device. */
export async function listModels({ manifestUrl }: ListModelsOptions = {}): Promise<ModelInfo[]> {
  const [manifest, digests] = await Promise.all([loadManifest(manifestUrl), cachedDigests()]);
  return manifest.models.map(({ id, languages, file }) => ({
    id,
    languages,
    defaultFor: languages.filter((code) => {
      const chosen =
        manifest.defaults[code.toLowerCase()] ??
        manifest.models.find((model) => model.languages.includes(code))?.id;
      return chosen === id;
    }),
    bytes: file.bytes,
    cached: digests.has(file.sha256),
  }));
}
