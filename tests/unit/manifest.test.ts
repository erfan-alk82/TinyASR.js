import { afterEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_MANIFEST } from '../../src/models/default-manifest.js';
import {
  ENGINE_ABI,
  loadManifest,
  parseManifest,
  resolveDetector,
  resolveModel,
} from '../../src/models/manifest.js';

const asset = { url: 'a.gz', bytes: 10, sha256: 'a'.repeat(64), compression: 'gzip' };
const valid = {
  schemaVersion: 1,
  engineAbi: ENGINE_ABI,
  license: 'Apache-2.0',
  defaults: {},
  vad: asset,
  models: [{ id: 'one', languages: ['en'], file: asset }],
};
const respond = (body: unknown, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

afterEach(() => vi.unstubAllGlobals());

describe('built-in manifest', () => {
  test('passes the validation of external manifests', () => {
    expect(parseManifest(DEFAULT_MANIFEST).models).toHaveLength(DEFAULT_MANIFEST.models.length);
  });

  test('pins an immutable revision over HTTPS', () => {
    expect(DEFAULT_MANIFEST.baseUrl).toMatch(
      /^https:\/\/huggingface\.co\/.*\/resolve\/[0-9a-f]{40}\//,
    );
  });

  test('resolves every language it lists', () => {
    for (const { languages } of DEFAULT_MANIFEST.models) {
      for (const code of languages)
        expect(resolveModel(DEFAULT_MANIFEST, code).language).toBe(code);
    }
  });
});

describe('resolveModel', () => {
  test.each([
    ['en', 'en-ru-uk', 'en'],
    ['fa', 'fa', 'fa'],
    ['FA', 'fa', 'fa'],
    ['uz', 'uz', 'uz-Latn'],
    ['UZ-cyrl', 'uz', 'uz-Cyrl'],
    ['zh', 'zh', 'zh-Hans'],
    ['sr-Latn', 'bg-sr-hr-bs-sl-mk', 'sr_latn'],
  ])('chooses a model and code for %s', (language, id, code) => {
    expect(resolveModel(DEFAULT_MANIFEST, language)).toMatchObject({ id, language: code });
  });

  test('uses the requested model when several know the language', () => {
    const model = resolveModel(DEFAULT_MANIFEST, 'fa', 'en-fa');
    expect(model.id).toBe('en-fa');
    expect(model.asr.url).toBe(`${DEFAULT_MANIFEST.baseUrl}en-fa.tzf.gz`);
  });

  test.each([
    ['', undefined, /language is required/],
    ['xx', undefined, /No model knows/],
    ['de', 'fa', /model fa does not know/],
    ['en', 'nope', /Unknown model/],
  ])('rejects language "%s" with model %s', (language, model, message) => {
    expect(() => resolveModel(DEFAULT_MANIFEST, language, model)).toThrow(message);
  });
});

describe('mirrors', () => {
  const file = { ...asset, mirrors: ['https://c.test/z.gz'] };
  const parsed = parseManifest({
    ...valid,
    vad: { ...asset, url: 'https://d.test/vad.gz' },
    baseUrl: 'https://a.test/x/',
    mirrors: ['https://b.test/y/'],
    models: [{ id: 'one', languages: ['en'], file }],
  });

  test('of the manifest hold for relative URLs, those of a file for that file', () => {
    const { asr, vad } = resolveModel(parsed, 'en');
    expect(asr.url).toBe('https://a.test/x/a.gz');
    expect(asr.mirrors).toEqual(['https://b.test/y/a.gz', 'https://c.test/z.gz']);
    expect(vad.mirrors).toEqual([]);
  });

  test('must use HTTPS', () => {
    const manifest = { ...parsed, mirrors: ['http://b.test/'] };
    expect(() => resolveModel(manifest, 'en')).toThrow(/HTTPS/);
  });

  test('built in are pinned to a commit', () => {
    const { vad, models } = DEFAULT_MANIFEST;
    const urls = [vad, ...models.map((model) => model.file)].flatMap(({ mirrors = [] }) => mirrors);
    expect(vad.mirrors).toHaveLength(1);
    for (const url of urls)
      expect(url).toMatch(/^https:\/\/raw\.githubusercontent\.com\/.*\/[0-9a-f]{40}\//);
  });
});

describe('resolveDetector', () => {
  test('gives the files and every language once', () => {
    const { detector, vad, languages } = resolveDetector(DEFAULT_MANIFEST);
    expect(detector.url).toBe(`${DEFAULT_MANIFEST.baseUrl}tinylid.bin.gz`);
    expect(vad.url).toBe(`${DEFAULT_MANIFEST.baseUrl}silero_vad.onnx.gz`);
    expect(languages).toContain('fa');
    expect(new Set(languages).size).toBe(languages.length);
  });

  test('is optional in a manifest, but validated and needed for detection', () => {
    expect(() => resolveDetector(parseManifest(valid))).toThrow(/no language detector/);
    const languageDetector = { ...asset, sha256: 'x' };
    expect(() => parseManifest({ ...valid, languageDetector })).toThrow(/languageDetector.sha256/);
  });
});

describe('parseManifest', () => {
  test.each([
    ['no object', null],
    ['another schema', { ...valid, schemaVersion: 2 }],
    ['no models', { ...valid, models: [] }],
    ['no voice detector', { ...valid, vad: undefined }],
    ['a bad digest', { ...valid, vad: { ...asset, sha256: 'xyz' } }],
    ['a bad size', { ...valid, vad: { ...asset, bytes: -1 } }],
    ['a huge size', { ...valid, vad: { ...asset, bytes: 1e12 } }],
    ['an unknown compression', { ...valid, vad: { ...asset, compression: 'zip' } }],
    ['mirrors that are no list', { ...valid, mirrors: 'https://b.test/' }],
    ['a bad mirror of a file', { ...valid, vad: { ...asset, mirrors: [1] } }],
    ['a missing URL', { ...valid, vad: { ...asset, url: '' } }],
    ['a model without id', { ...valid, models: [{ languages: ['en'], file: asset }] }],
    ['a model without languages', { ...valid, models: [{ id: 'x', languages: [], file: asset }] }],
  ])('rejects %s', (_, manifest) => {
    expect(() => parseManifest(manifest)).toThrow(
      expect.objectContaining({ code: 'MODEL_INCOMPATIBLE' }),
    );
  });

  test('explains an engine version mismatch', () => {
    expect(() => parseManifest({ ...valid, engineAbi: 9 })).toThrow(/version 9/);
  });
});

describe('loadManifest', () => {
  test('resolves model URLs against the location of the manifest', async () => {
    respond(valid);
    const manifest = await loadManifest('https://cdn.test/asr/manifest.json');
    expect(resolveModel(manifest, 'en').asr.url).toBe('https://cdn.test/asr/a.gz');
  });

  test('allows plain HTTP only on this computer', async () => {
    respond(valid);
    const local = await loadManifest('http://localhost:1/manifest.json');
    expect(resolveModel(local, 'en').asr.url).toBe('http://localhost:1/a.gz');
    const remote = await loadManifest('http://cdn.test/manifest.json');
    expect(() => resolveModel(remote, 'en')).toThrow(/HTTPS/);
  });

  test('reports a failed download', async () => {
    respond({}, 404);
    await expect(loadManifest('https://cdn.test/m.json')).rejects.toMatchObject({
      code: 'MODEL_DOWNLOAD_FAILED',
    });
  });

  test('reports an abort as such', async () => {
    vi.stubGlobal('fetch', async () => Promise.reject(new Error('aborted')));
    await expect(
      loadManifest('https://cdn.test/m.json', AbortSignal.abort()),
    ).rejects.toMatchObject({ code: 'ABORTED' });
  });
});
