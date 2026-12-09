import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { registry, githubProvider } from './index.ts';
import { parseInvocation } from './core/cli-options.ts';
const invocation = parseInvocation(registry, process.argv.slice(2));
if (invocation.kind === 'list') {
  console.log(
    'Usage: npm run generate -- <component> --format png|gif|svg --out file [component parameters]',
  );
  console.log(
    registry
      .list()
      .map((c) => `${c.id} [${c.formats.join(', ')}] — ${c.title}`)
      .join('\n'),
  );
} else if (invocation.kind === 'help') {
  const c = invocation.component;
  console.log(
    JSON.stringify(
      { id: c.id, formats: c.formats, requiresProfile: c.requiresProfile, parameters: c.parameters ?? {} },
      null,
      2,
    ),
  );
} else {
  const { component, options, out } = invocation;
  const provider = component.requiresProfile ? githubProvider(process.env.GITHUB_TOKEN ?? '') : undefined;
  const result = await registry.render(component.id, { options, provider });
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, result.body);
  console.log(`Wrote ${out} (${result.contentType})`);
}
