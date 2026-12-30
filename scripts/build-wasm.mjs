/**
 * Builds the engine from the pinned upstream source into .cache/wasm. It does not replace the
 * vendored binaries: compilers differ, so compare behavior with `npm run wasm:build -- --test`.
 * Needs Git, Rust 1.85+ and `rustup target add wasm32-unknown-unknown`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fromRoot, readUpstream } from './lib.mjs';

const BUILDS = [
  ['tinyasr-simd.wasm', '+simd128'],
  ['tinyasr-relaxed-simd.wasm', '+simd128,+relaxed-simd'],
];
const { repository, commit } = await readUpstream();
const output = fromRoot('.cache/wasm');
const source = path.join(output, `tinyasr-${commit.slice(0, 12)}`);
const run = (command, args, options = {}) =>
  execFileSync(command, args, { stdio: 'inherit', ...options });

if (!existsSync(path.join(source, 'web/wasm/Cargo.toml'))) {
  await mkdir(source, { recursive: true });
  const git = (...args) => run('git', args, { cwd: source });
  git('init', '--quiet');
  // The repository has 1.2 GB of models; fetch the source only.
  git('sparse-checkout', 'set', '--no-cone', '/*', '!/models/', '!/benchmark.*');
  git('fetch', '--quiet', '--depth=1', '--filter=blob:none', repository, commit);
  git('checkout', '--quiet', commit);
}

// Keep local paths out of the binaries.
const remap = [source, homedir()].map((from, i) => `--remap-path-prefix=${from}=/build${i}`);
for (const [name, features] of BUILDS) {
  const targetDirectory = path.join(output, 'target', name);
  run(
    'cargo',
    ['build', '--release', '--target', 'wasm32-unknown-unknown', '--target-dir', targetDirectory],
    {
      cwd: path.join(source, 'web/wasm'),
      env: {
        ...process.env,
        CARGO_ENCODED_RUSTFLAGS: ['-C', `target-feature=${features}`, ...remap].join('\x1f'),
      },
    },
  );
  const built = path.join(targetDirectory, 'wasm32-unknown-unknown/release/tinyasr_web.wasm');
  await copyFile(built, path.join(output, name));
}

if (process.argv.includes('--test')) {
  run(process.execPath, [fromRoot('scripts/fetch-models.mjs'), 'en-fa']);
  run(
    process.execPath,
    [fromRoot('node_modules/vitest/vitest.mjs'), 'run', '--project', 'integration'],
    {
      cwd: fromRoot(),
      env: { ...process.env, TINYASR_WASM_DIR: output },
    },
  );
}
