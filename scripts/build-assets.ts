import { registry } from '../src/index.ts';
import { buildAssets } from '../src/core/build-assets.ts';
await buildAssets(registry, 'public', console.log);
