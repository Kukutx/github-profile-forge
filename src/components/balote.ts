import { createBalote } from '../engine/pixel-plays-balote.mjs';
import { pixelComponent } from '../engine/pixel-component.ts';
export const balote = pixelComponent(
  'balote',
  'Balote — Pixel Plays',
  'Autonomous bocce game on a sand court under a tree.',
  createBalote,
);
