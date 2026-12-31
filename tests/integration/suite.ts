import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, test } from 'vitest';
import { DEFAULT_MANIFEST } from '../../src/models/default-manifest.js';
import { resolveDetector } from '../../src/models/manifest.js';
import type { ModelAsset, ResolvedAsset } from '../../src/models/manifest.js';
import { InferenceHost } from '../../src/worker/host.js';
import { PROTOCOL_VERSION } from '../../src/worker/protocol.js';
import type { Command, WorkerEvent } from '../../src/worker/protocol.js';
import { createEngine } from '../../src/wasm/adapter.js';
import { readWav } from '../helpers.js';

/** The real engine and model on real speech, through the same code the browser worker runs. */
const root = new URL('../../', import.meta.url);
const languageDetector = DEFAULT_MANIFEST.languageDetector!;
const model = DEFAULT_MANIFEST.models.find(({ id }) => id === 'en-fa')!;
const read = (asset: ModelAsset) => readFile(new URL(`.cache/models/${asset.url}`, root));
const fixture = (name: string) => readWav(new URL(`tests/fixtures/${name}.wav`, root));

const SPOKEN = {
  en: "many people don't think about them as dinosaurs because they have feathers and can fly",
  fa: 'این کمیسیون پاسخ مارتلی بود به اعتراضات گسترده ضد حکومتی که در ماه اکتبر آغاز شد',
};
const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}' ]/gu, '')
    .split(/\s+/);

/** Share of reference words found in order (longest common subsequence). */
function recall(reference: string, actual: string): number {
  const [a, b] = [words(reference), words(actual)];
  const rows = a.reduce<number[]>(
    (previous, word) => {
      const row = [0];
      b.forEach((other, j) => {
        row.push(word === other ? previous[j]! + 1 : Math.max(previous[j + 1]!, row[j]!));
      });
      return row;
    },
    Array<number>(b.length + 1).fill(0),
  );
  return rows.at(-1)! / a.length;
}

/** One file per binary calls this, so that they run in parallel. */
export function describeEngine(file: string): void {
  describe(file, () => {
    let wasm: Buffer<ArrayBuffer>;
    let assets: Map<string, Buffer<ArrayBuffer>>;

    beforeAll(async () => {
      wasm = await readFile(
        path.join(
          process.env.TINYASR_WASM_DIR ?? fileURLToPath(new URL('vendor/tinyasr', root)),
          file,
        ),
      );
      assets = new Map([
        [model.file.sha256, await read(model.file)],
        [DEFAULT_MANIFEST.vad.sha256, await read(DEFAULT_MANIFEST.vad)],
        [languageDetector.sha256, await read(languageDetector)],
      ]);
    });

    const asDataUrl = (asset: ModelAsset): ResolvedAsset => ({
      ...asset,
      mirrors: [],
      url: `data:application/octet-stream;base64,${assets.get(asset.sha256)!.toString('base64')}`,
    });

    async function detect(samples: Float32Array<ArrayBuffer>) {
      const events: WorkerEvent[] = [];
      await new InferenceHost((event) => events.push(event)).handle({
        type: 'DETECT',
        id: 1,
        protocol: PROTOCOL_VERSION,
        config: {
          detector: asDataUrl(languageDetector),
          vad: asDataUrl(DEFAULT_MANIFEST.vad),
          cache: false,
          wasm: new Uint8Array(wasm).buffer,
          languages: resolveDetector(DEFAULT_MANIFEST).languages,
          samples,
          sampleRate: 16_000,
        },
      });
      const last = events.at(-1);
      if (last?.type !== 'DETECTED') throw new Error(`no result: ${JSON.stringify(last)}`);
      return last.detected;
    }

    async function startHost(language: 'en' | 'fa') {
      const events: WorkerEvent[] = [];
      const host = new InferenceHost((event) => events.push(event));
      const send = (command: Command) => host.handle(command);
      await send({
        type: 'INIT',
        id: 1,
        protocol: PROTOCOL_VERSION,
        config: {
          modelId: model.id,
          language,
          asr: asDataUrl(model.file),
          vad: asDataUrl(DEFAULT_MANIFEST.vad),
          cache: false,
          wasm: new Uint8Array(wasm).buffer,
          runtime: 'simd',
        },
      });
      expect(events.filter(({ type }) => type === 'ERROR')).toEqual([]);
      expect(events.at(-1)).toMatchObject({ type: 'READY', info: { engineVersion: 10 } });
      const result = () => {
        const last = events.at(-1);
        if (last?.type !== 'RESULT') throw new Error(`no result: ${JSON.stringify(last)}`);
        return last.transcript;
      };
      return { events, send, result };
    }

    test.each(['en', 'fa'] as const)(
      'recognizes %s from a file and from a stream',
      async (language) => {
        const { events, send, result } = await startHost(language);
        const samples = await fixture(language);
        const duration = samples.length / 16_000;

        await send({ type: 'TRANSCRIBE', id: 2, samples: samples.slice(), sampleRate: 16_000 });
        const transcript = result();
        expect(recall(SPOKEN[language], transcript.text)).toBeGreaterThan(0.85);
        const early = events.filter((event) => event.type === 'FINAL');
        expect(early.map(({ segment }) => segment)).toEqual(transcript.segments);
        expect(transcript.duration).toBeCloseTo(duration);
        const timed = transcript.segments.flatMap((segment) => segment.words!);
        expect(timed.every(({ start, end }) => start >= 0 && end >= start && end <= duration)).toBe(
          true,
        );

        const liveStart = events.length;
        await send({ type: 'START', id: 3, sampleRate: 16_000 });
        for (let i = 0; i < samples.length; i += 3_200) {
          await send({ type: 'AUDIO', id: 3, samples: samples.slice(i, i + 3_200) });
        }
        await send({ type: 'STOP', id: 3 });
        expect(recall(SPOKEN[language], result().text)).toBeGreaterThan(0.85);
        expect(events.some(({ type }) => type === 'PARTIAL')).toBe(true);
        const finals = events
          .slice(liveStart)
          .filter((event) => event.type === 'FINAL')
          .map(({ segment }) => segment);
        expect(finals).toEqual(result().segments);
      },
    );

    test('hears which of all languages is spoken', async () => {
      for (const language of ['en', 'fa'] as const) {
        const detected = await detect((await fixture(language)).slice());
        expect(detected?.language).toBe(language);
        expect(detected?.confidence).toBeGreaterThan(0.5);
      }
      expect(await detect(new Float32Array(32_000))).toBeNull();
    });

    test('returns nothing for silence and refuses wrong models', async () => {
      const { send, result } = await startHost('en');
      await send({
        type: 'TRANSCRIBE',
        id: 2,
        samples: new Float32Array(32_000),
        sampleRate: 16_000,
      });
      expect(result()).toMatchObject({ text: '', segments: [] });
      const vad = gunzipSync(assets.get(DEFAULT_MANIFEST.vad.sha256)!);
      const broken = createEngine({ wasm, asr: new Uint8Array(64), vad });
      await expect(broken).rejects.toMatchObject({ code: 'MODEL_INCOMPATIBLE' });
      await expect(createEngine({ wasm: new Uint8Array(8), asr: vad, vad })).rejects.toMatchObject({
        code: 'UNSUPPORTED_BROWSER',
      });
    });
  });
}
