import { createNodeServer } from './api/node.ts';
import { githubProvider, cachedProvider } from './providers/github.ts';
const provider = process.env.GITHUB_TOKEN
  ? cachedProvider(githubProvider(process.env.GITHUB_TOKEN))
  : undefined;
const port = Number(process.env.PORT ?? 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('PORT must be an integer between 1 and 65535');
createNodeServer({
  provider,
  allowPixelRender: true,
  defaultUsername: process.env.DEFAULT_USERNAME?.trim(),
}).listen(port, '127.0.0.1', () => console.log(`ProfileForge: http://127.0.0.1:${port}`));
