/**
 * Writes src/generated: the worker, the audio worklet and the engine binaries as modules that export
 * strings. Bundlers then need no configuration to ship them.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { fromRoot, verifyWasm } from './lib.mjs';

async function bundleScript(entry) {
  const { outputFiles } = await build({
    entryPoints: [fromRoot(entry)],
    bundle: true,
    write: false,
    minify: true,
    format: 'iife',
    target: 'es2022',
    legalComments: 'none',
  });
  return outputFiles[0].text;
}

/** Returns the scripts, so the build can also write them as separate files. */
export async function generateAssets() {
  const wasmFiles = await verifyWasm();
  const [worker, worklet] = await Promise.all([
    bundleScript('src/worker/inference.worker.ts'),
    bundleScript('src/audio/pcm.worklet.ts'),
  ]);
  await mkdir(fromRoot('src/generated'), { recursive: true });
  const emit = (name, text) =>
    writeFile(
      fromRoot('src/generated', `${name}.ts`),
      `const text: string = ${JSON.stringify(text)};\nexport default text;\n`,
    );
  await Promise.all([
    emit('worker-source', worker),
    emit('worklet-source', worklet),
    ...wasmFiles.map(async (file) => {
      const bytes = await readFile(fromRoot('vendor/tinyasr', file));
      const name = file.replace(/^tinyasr-(.*)\.wasm$/, 'wasm-$1');
      return emit(name, bytes.toString('base64'));
    }),
  ]);
  return { worker, worklet, wasmFiles };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await generateAssets();
