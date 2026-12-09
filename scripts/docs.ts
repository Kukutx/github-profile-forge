// Rewrites docs/parameters.md from the component registry.
import { writeFile } from 'node:fs/promises';
import { registry } from '../src/index.ts';
import { parameterDocs } from '../src/core/parameter-docs.ts';

await writeFile('docs/parameters.md', parameterDocs(registry));
console.log('Wrote docs/parameters.md');
