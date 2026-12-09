import { createLaundry } from '../engine/pixel-plays-laundry.mjs';
import { pixelComponent } from '../engine/pixel-component.ts';
export const laundry = pixelComponent(
  'laundry',
  'Rooftop Laundry — Pixel Plays',
  'Original rooftop scene, wind, washing and autonomous collection.',
  createLaundry,
);
