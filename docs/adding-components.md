# Add a component

## 1. Create a module

```ts
import type { Component } from '../core/types.ts';
import { card, escapeXml } from '../renderers/svg.ts';

export const example: Component = {
  id: 'example',
  title: 'Example',
  category: 'decoration',
  formats: ['svg'],
  requiresProfile: false,
  parameters: {
    message: { type: 'string', label: 'Message', default: 'Hello', maxLength: 40 }
  },
  execution: 'dynamic',
  revision: 1,
  render({ options }) {
    const message = escapeXml(String(options.params?.message ?? 'Hello'));
    return {
      contentType: 'image/svg+xml',
      body: card(300, 80, 'Example', options.theme,
        '<text x="15" y="45">' + message + '</text>')
    };
  }
};
```

## 2. Register it once

Import it into `src/index.ts` and add `.register(example)`. Do not edit the API handler, Worker routing, gallery, CLI or build script. They discover the metadata.

```sh
npm run generate -- example --message "Hello" --out output/example.svg
```

## 3. Add tests

Test every supported format, parameter bounds, XML escaping, dependency errors, empty data, deterministic output (where applicable), and any custom calculations. If you add a heavy component, test its execution policy and CPU/memory budget. Use explicit data semantics; never label a bounded calendar as lifetime.

## Pixel scenes

Implement the `PixelScene` interface: width, height, advance(seconds), and render() returning a fresh Uint32Array of little-endian RGBA words. Optional backgroundMask() identifies white unpainted background pixels after render. Use `pixelComponent(id, title, description, factory)` to inherit image formats, theme, seed, frame count, FPS, start time, and pre-render policy. For an asynchronous profile-driven scene or non-default dimensions, use definePixelComponent({ id, title, description, dimensions, requiresProfile, dataNeeds, create(context) }). Profile-dependent scenes default to compute-only execution; no API changes are needed. Component-specific parameters may be merged into the adapter schema. Balote and Laundry demonstrate reusing the original isolated rasterizer. Any new adaptation must preserve the applicable license and credits.

## Parameter schema

Integer, enum, boolean and string declarations are supported. Give each a valid default, meaningful label, and bounds or allowed values. Defaults must be safe and usable. `username`, `theme`, `format`, `out`, and `help` are reserved. Keep revisions updated if output semantics change. Avoid arbitrary user-controlled URL fetching, unescaped SVG, unbounded sizes, and private-data access.
