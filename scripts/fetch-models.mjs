/** Downloads verified models to .cache/models for tests: node scripts/fetch-models.mjs en-fa */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fromRoot, readManifest, sha256 } from './lib.mjs';

const manifest = await readManifest();
const directory = fromRoot('.cache/models');
await mkdir(directory, { recursive: true });

async function ensure({ url, sha256: expected }) {
  const file = `${directory}/${url}`;
  const existing = await readFile(file).catch(() => undefined);
  if (existing && sha256(existing) === expected) return;
  const response = await fetch(manifest.baseUrl + url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== expected) throw new Error(`${url}: wrong checksum`);
  await writeFile(file, bytes);
}

const assets = process.argv.slice(2).map((id) => {
  const model = manifest.models.find((entry) => entry.id === id);
  if (!model) throw new Error(`unknown model ${id}`);
  return model.file;
});
await Promise.all([manifest.vad, manifest.languageDetector, ...assets].map(ensure));
