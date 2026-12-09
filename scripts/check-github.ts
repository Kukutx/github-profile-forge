import { registry, componentOptions, githubProvider, cachedProvider } from '../src/index.ts';
const username = process.argv[2] ?? 'Kukutx',
  token = process.env.GITHUB_TOKEN;
if (!token) throw new Error('GITHUB_TOKEN required: use an appropriately scoped public-data token');
const provider = cachedProvider(githubProvider(token));
for (const c of registry.list().filter((c) => c.requiresProfile)) {
  const result = await registry.render(c.id, {
    options: componentOptions(c, new URLSearchParams({ username })),
    provider,
  });
  if (typeof result.body !== 'string' || !result.body.startsWith('<svg '))
    throw new Error(`Invalid live output: ${c.id}`);
  console.log(`Live GitHub data: ${c.id} OK`);
}

const historicalYear = String(new Date().getUTCFullYear() - 1);
for (const c of registry.list().filter((c) => c.requiresProfile && c.parameters?.year)) {
  const result = await registry.render(c.id, {
    options: componentOptions(c, new URLSearchParams({ username, year: historicalYear })),
    provider,
  });
  if (typeof result.body !== 'string' || !result.body.startsWith('<svg '))
    throw new Error(`Invalid historical output: ${c.id}`);
  console.log(`Live historical GitHub data: ${c.id} OK`);
}
