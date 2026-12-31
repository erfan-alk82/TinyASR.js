/**
 * Packs the package, installs it into an empty Vite project outside the repository, and checks
 * types, both entry points and the production bundle, as a consumer would see them.
 */
import { execFileSync, execSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fromRoot, readJson } from './lib.mjs';

const directory = await mkdtemp(path.join(tmpdir(), 'tinyasr-consumer-'));
const run = (command, cwd = directory) =>
  execSync(command, { cwd, stdio: 'pipe', encoding: 'utf8' });

try {
  const [{ filename, files }] = JSON.parse(
    run(`npm pack --json --ignore-scripts --pack-destination "${directory}"`, fromRoot()),
  );
  const paths = files.map((file) => file.path);
  const tarball = path.join(directory, filename);
  const tool = (name, ...args) =>
    execFileSync(process.execPath, [fromRoot('node_modules', name), ...args], { stdio: 'pipe' });
  tool('publint/src/cli.js', tarball, '--strict');
  // The package has ES modules only, so CommonJS consumers and old resolution are not checked.
  tool(
    '@arethetypeswrong/cli/dist/index.js',
    tarball,
    '--profile',
    'esm-only',
    '--exclude-entrypoints',
    './manifest.json',
  );
  for (const required of [
    'LICENSE',
    'THIRD_PARTY_NOTICES.md',
    'README.md',
    'dist/index.js',
    'dist/react.js',
    'dist/types/index.d.ts',
    'dist/types/react/index.d.ts',
    'dist/assets/worker.js',
    'dist/assets/LICENSE-tinyasr',
  ]) {
    if (!paths.includes(required)) throw new Error(`the package lacks ${required}`);
  }
  const { devDependencies: versions } = await readJson(fromRoot('package.json'));
  const { devDependencies: tools } = await readJson(fromRoot('playground/package.json'));
  const pick = (from, ...names) => Object.fromEntries(names.map((name) => [name, from[name]]));
  await writeFile(
    path.join(directory, 'package.json'),
    JSON.stringify({
      private: true,
      type: 'module',
      dependencies: {
        'tinyasr-react': `file:./${filename}`,
        ...pick(versions, 'react', 'react-dom'),
      },
      devDependencies: {
        ...pick(versions, 'typescript', '@types/react', '@types/react-dom'),
        ...pick(tools, 'vite'),
      },
    }),
  );
  await mkdir(path.join(directory, 'src'));
  await cp(fromRoot('examples/react/Dictation.tsx'), path.join(directory, 'src/Dictation.tsx'));
  await writeFile(
    path.join(directory, 'src/main.tsx'),
    `import { createRoot } from 'react-dom/client';
import { createTinyASR, toSRT, TinyASRError } from 'tinyasr-react';
import manifest from 'tinyasr-react/manifest.json';
import { Dictation } from './Dictation';
createRoot(document.body).render(<Dictation />);
export const run = async (file: File): Promise<string> => {
  const asr = await createTinyASR({ language: manifest.models[0]!.languages[0]! });
  return asr.transcribe(file).then(toSRT, (error: TinyASRError) => error.code);
};
`,
  );
  await writeFile(
    path.join(directory, 'index.html'),
    '<script type="module" src="/src/main.tsx"></script>',
  );
  await writeFile(
    path.join(directory, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        jsx: 'react-jsx',
        strict: true,
        noEmit: true,
        resolveJsonModule: true,
        noUncheckedIndexedAccess: true,
        lib: ['ES2023', 'DOM'],
      },
      include: ['src'],
    }),
  );
  run('npm install --no-audit --no-fund --ignore-scripts --prefer-offline');
  run('npx tsc');
  run('npx vite build');
  const server = run(
    `node -e "Promise.all([import('tinyasr-react'), import('tinyasr-react/react')]).then(([core, react]) => console.log(typeof core.createTinyASR, typeof react.useTinyASR))"`,
  );
  if (server.trim() !== 'function function') throw new Error(`unexpected exports: ${server}`);
  const chunks = await readdir(path.join(directory, 'dist/assets'));
  if (!chunks.some((name) => name.startsWith('wasm-simd')))
    throw new Error('the engine was not bundled');
  console.log(`${filename}: ${paths.length} files, usable from a new project`);
} catch (error) {
  console.error(String(error.stdout || error));
  process.exitCode = 1;
} finally {
  await rm(directory, { recursive: true, force: true });
}
