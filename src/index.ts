import { Registry } from './core/registry.ts';
import { balote } from './components/balote.ts';
import { laundry } from './components/laundry.ts';
import { stats, streak, heatmap, activity, languages } from './components/cards.ts';
import { snake } from './components/snake.ts';
import { typing } from './components/typing.ts';
export const registry = new Registry()
  .register(balote)
  .register(laundry)
  .register(stats)
  .register(streak)
  .register(heatmap)
  .register(activity)
  .register(languages)
  .register(snake)
  .register(typing);
export { Registry } from './core/registry.ts';
export { optionsFrom, componentOptions, canonicalParams, assetPath, InputError } from './core/options.ts';
export { githubProvider, cachedProvider } from './providers/github.ts';
export { pixelComponent, definePixelComponent } from './engine/pixel-component.ts';
export type * from './core/types.ts';
export type * from './engine/scene.ts';

export { renderProvider, validateCalendar, validateOverview, DataError } from './core/data.ts';
export { themes, themeNames, theme } from './themes/index.ts';
