import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registry, themeNames } from '../src/index.ts';
import { parameterDocs } from '../src/core/parameter-docs.ts';
import { VERSION } from '../src/core/version.ts';

test('docs/parameters.md matches the registry (run npm run docs after changing parameters)', async () => {
  const committed = (await readFile('docs/parameters.md', 'utf8')).replaceAll('\r\n', '\n');
  assert.equal(committed, parameterDocs(registry));
});

test('README names every component and theme, and the version is the same everywhere', async () => {
  const readme = await readFile('README.md', 'utf8');
  for (const c of registry.list()) assert.match(readme, new RegExp(`^\\| \`${c.id}\` +\\|`, 'm'), c.id);
  for (const name of themeNames) assert.ok(readme.includes(`\`${name}\``), name);
  const pkg = JSON.parse(await readFile('package.json', 'utf8')) as { version: string };
  assert.equal(VERSION, pkg.version);
  assert.ok((await readFile('CHANGELOG.md', 'utf8')).includes(`## ${VERSION}`));
});
