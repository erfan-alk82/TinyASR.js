/** Writes the table in docs/models.md from the manifest. */
import { readFile, writeFile } from 'node:fs/promises';
import { format } from 'prettier';
import { fromRoot, readManifest } from './lib.mjs';

const START = '<!-- models:start -->';
const END = '<!-- models:end -->';
const { models, defaults } = await readManifest();
const ownerOf = (code) =>
  defaults[code] ?? models.find(({ languages }) => languages.includes(code)).id;

const rows = models.map(({ id, languages, file }) => {
  const codes = languages.map((code) => (ownerOf(code) === id ? `**${code}**` : code)).join(', ');
  return `| \`${id}\` | ${codes} | ${(file.bytes / 1e6).toFixed(1)} MB |`;
});
const table = ['| Model id | Language codes | Download |', '| --- | --- | --- |', ...rows].join(
  '\n',
);

const path = fromRoot('docs/models.md');
const text = await readFile(path, 'utf8');
const [before] = text.split(START);
const after = text.split(END)[1];
const updated = `${before}${START}\n\n${table}\n\n${END}${after}`;
await writeFile(path, await format(updated, { parser: 'markdown', printWidth: 100 }));
