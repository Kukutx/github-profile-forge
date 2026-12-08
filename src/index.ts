import { Registry } from './core/registry.ts';
import { balote } from './components/balote.ts';
import { stats,streak,heatmap,activity } from './components/cards.ts';
export const registry = new Registry().register(balote).register(stats).register(streak).register(heatmap).register(activity);
export { Registry } from './core/registry.ts';
export { optionsFrom,InputError } from './core/options.ts';
export { githubProvider,cachedProvider } from './providers/github.ts';
export type * from './core/types.ts';
