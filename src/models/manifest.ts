import { TinyASRError } from '../errors.js';
import { DEFAULT_MANIFEST } from './default-manifest.js';

/** Version of the engine's API and model format this package was built for. */
export const ENGINE_ABI = 10;

const SCHEMA_VERSION = 1;
const MAX_ASSET_BYTES = 256 * 1024 * 1024;

export interface ModelAsset {
  /** Absolute, or relative to the manifest's `baseUrl`. */
  url: string;
  /** More absolute URLs of the same file, tried in order when `url` fails. */
  mirrors?: readonly string[];
  /** Size and digest of the file as served, before decompression. */
  bytes: number;
  sha256: string;
  compression: 'gzip' | 'none';
}

export interface ModelEntry {
  id: string;
  languages: readonly string[];
  file: ModelAsset;
}

export interface ModelManifest {
  schemaVersion: number;
  engineAbi: number;
  upstreamCommit?: string;
  revision?: string;
  license: string;
  /** Prefix of relative asset URLs. Default: the manifest's own location. */
  baseUrl?: string;
  /** Other prefixes with the same files, tried in order when `baseUrl` fails. */
  mirrors?: readonly string[];
  /** The model to use for a language that several models know. */
  defaults: Readonly<Record<string, string>>;
  /** Silero voice activity detection, needed by every model. */
  vad: ModelAsset;
  /** Language detection. Without it `detectLanguage` is not available. */
  languageDetector?: ModelAsset;
  models: readonly ModelEntry[];
}

/** An asset with absolute URLs, ready to download. */
export type ResolvedAsset = Required<ModelAsset>;

export interface ResolvedModel {
  id: string;
  /** The model's own spelling of the requested language code. */
  language: string;
  asr: ResolvedAsset;
  vad: ResolvedAsset;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function invalid(detail: string): TinyASRError {
  return new TinyASRError('MODEL_INCOMPATIBLE', `Invalid model manifest: ${detail}`);
}

function parseMirrors(value: unknown, name: string): { mirrors?: string[] } {
  if (value === undefined) return {};
  const isValid =
    Array.isArray(value) &&
    value.every((url): url is string => typeof url === 'string' && url !== '');
  if (!isValid) throw invalid(`${name}mirrors`);
  return { mirrors: value };
}

function parseAsset(value: unknown, name: string): ModelAsset {
  if (!isRecord(value)) throw invalid(`${name} is missing`);
  const { url, bytes, sha256, compression, mirrors } = value;
  if (typeof url !== 'string' || !url) throw invalid(`${name}.url`);
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0) {
    throw invalid(`${name}.bytes`);
  }
  if (bytes > MAX_ASSET_BYTES) throw invalid(`${name} is larger than ${MAX_ASSET_BYTES} bytes`);
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw invalid(`${name}.sha256`);
  if (compression !== 'gzip' && compression !== 'none') throw invalid(`${name}.compression`);
  return { url, bytes, sha256, compression, ...parseMirrors(mirrors, `${name}.`) };
}

function parseModel(value: unknown, index: number): ModelEntry {
  const name = `models[${index}]`;
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id) throw invalid(`${name}.id`);
  const { id, languages } = value;
  if (
    !Array.isArray(languages) ||
    !languages.length ||
    !languages.every((code): code is string => typeof code === 'string' && code !== '')
  ) {
    throw invalid(`${name}.languages`);
  }
  return { id, languages, file: parseAsset(value.file, `${name}.file`) };
}

/** Checks untrusted JSON and returns only the known fields. */
export function parseManifest(value: unknown): ModelManifest {
  if (!isRecord(value)) throw invalid('not an object');
  if (value.schemaVersion !== SCHEMA_VERSION)
    throw invalid(`schemaVersion must be ${SCHEMA_VERSION}`);
  if (value.engineAbi !== ENGINE_ABI) {
    throw new TinyASRError(
      'MODEL_INCOMPATIBLE',
      `The manifest is for engine version ${String(value.engineAbi)}; this package has ${ENGINE_ABI}`,
    );
  }
  if (!Array.isArray(value.models) || !value.models.length) throw invalid('models');
  const defaults = isRecord(value.defaults) ? value.defaults : {};
  return {
    schemaVersion: SCHEMA_VERSION,
    engineAbi: ENGINE_ABI,
    license: typeof value.license === 'string' ? value.license : 'unknown',
    ...(typeof value.baseUrl === 'string' && { baseUrl: value.baseUrl }),
    ...parseMirrors(value.mirrors, ''),
    defaults: Object.fromEntries(
      Object.entries(defaults).filter((e): e is [string, string] => typeof e[1] === 'string'),
    ),
    vad: parseAsset(value.vad, 'vad'),
    ...(value.languageDetector !== undefined && {
      languageDetector: parseAsset(value.languageDetector, 'languageDetector'),
    }),
    models: value.models.map(parseModel),
  };
}

function isAllowedUrl({ protocol, hostname }: URL): boolean {
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  return protocol === 'https:' || (protocol === 'http:' && isLocal);
}

function toAbsolute(url: string, base?: string): string {
  let absolute: URL;
  try {
    absolute = new URL(url, base);
  } catch {
    throw invalid(`bad URL ${url}`);
  }
  if (!isAllowedUrl(absolute)) throw invalid(`${absolute.href} must use HTTPS`);
  return absolute.href;
}

type Hosts = Pick<ModelManifest, 'baseUrl' | 'mirrors'>;

function resolveAsset(asset: ModelAsset, { baseUrl, mirrors = [] }: Hosts): ResolvedAsset {
  const isRelative = !/^[a-z][a-z\d+.-]*:/i.test(asset.url);
  return {
    ...asset,
    url: toAbsolute(asset.url, baseUrl),
    mirrors: [
      ...(isRelative ? mirrors : []).map((base) => toAbsolute(asset.url, base)),
      ...(asset.mirrors ?? []).map((url) => toAbsolute(url)),
    ],
  };
}

/** Loads the manifest at `url`, or returns the built-in one. */
export async function loadManifest(url?: string, signal?: AbortSignal): Promise<ModelManifest> {
  if (url === undefined) return DEFAULT_MANIFEST;
  let href: string;
  try {
    href = new URL(url, globalThis.location?.href).href;
  } catch (cause) {
    throw new TinyASRError('INVALID_ARGUMENT', `Invalid manifest URL: ${url}`, { cause });
  }
  let body: unknown;
  try {
    const response = await fetch(href, { signal: signal ?? null });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    body = await response.json();
  } catch (cause) {
    if (signal?.aborted) throw new TinyASRError('ABORTED', 'The operation was aborted', { cause });
    throw new TinyASRError('MODEL_DOWNLOAD_FAILED', `Could not load the manifest ${href}`, {
      cause,
    });
  }
  const manifest = parseManifest(body);
  return { ...manifest, baseUrl: new URL(manifest.baseUrl ?? '.', href).href };
}

/** The files for language detection, and every language the manifest has a model for. */
export function resolveDetector(manifest: ModelManifest) {
  const { languageDetector, vad, models } = manifest;
  if (!languageDetector) {
    throw new TinyASRError('INVALID_ARGUMENT', 'The manifest has no language detector');
  }
  return {
    detector: resolveAsset(languageDetector, manifest),
    vad: resolveAsset(vad, manifest),
    languages: [...new Set(models.flatMap((model) => model.languages))],
  };
}

/** Ignores case, and the underscore that one upstream code (`sr_latn`) has for a hyphen. */
const normalize = (code: string): string => code.toLowerCase().replaceAll('_', '-');

/** The exact code first, then the first variant of a plain language: `uz` finds `uz-Latn`. */
function matchLanguage(codes: readonly string[], wanted: string): string | undefined {
  const code = normalize(wanted);
  return (
    codes.find((candidate) => normalize(candidate) === code) ??
    codes.find((candidate) => normalize(candidate).startsWith(`${code}-`))
  );
}

/** Picks the model and the model's own language code for a request. */
export function resolveModel(
  manifest: ModelManifest,
  language: string,
  modelId?: string,
): ResolvedModel {
  if (typeof language !== 'string' || !language.trim()) {
    throw new TinyASRError('INVALID_ARGUMENT', 'A language is required, for example "en" or "fa"');
  }
  const wanted = language.trim();
  const preferred = modelId ?? manifest.defaults[wanted.toLowerCase()];
  const candidates =
    preferred === undefined
      ? manifest.models
      : manifest.models.filter((model) => model.id === preferred);
  if (!candidates.length) throw new TinyASRError('INVALID_ARGUMENT', `Unknown model: ${preferred}`);

  for (const model of candidates) {
    const code = matchLanguage(model.languages, wanted);
    if (code === undefined) continue;
    return {
      id: model.id,
      language: code,
      asr: resolveAsset(model.file, manifest),
      vad: resolveAsset(manifest.vad, manifest),
    };
  }
  const scope = modelId === undefined ? 'No model' : `The model ${modelId} does not`;
  throw new TinyASRError(
    'INVALID_ARGUMENT',
    `${scope} ${modelId === undefined ? 'knows' : 'know'} the language "${wanted}"`,
  );
}
