# Add a component

## 1. Create a module

Put it in `src/components/`. A card spreads `cardParameters(...)` into its parameters and draws with `cardKit(context)`, which turns the common options (theme and color overrides, title, language, border, corner radius) into a palette, localized text and a card frame.

```ts
import type { Component } from '../core/types.ts';
import { cardKit, cardParameters } from './kit.ts';

export const example: Component = {
  id: 'example',
  title: 'Example',
  description: 'A greeting in a card.',
  category: 'decoration',
  formats: ['svg'],
  requiresProfile: false,
  parameters: {
    message: { type: 'string', label: 'Message', default: 'Hello', maxLength: 40, group: 'content' },
    ...cardParameters({ colors: ['bg', 'fg', 'border'], locale: false }),
  },
  revision: 1,
  render(context) {
    const k = cardKit(context);
    const heading = k.heading('Example');
    const top = k.top(30);
    const message = String(context.options.params?.message ?? 'Hello');
    const body =
      (heading === undefined ? '' : k.fitted(15, 24, heading, 14, 270, 'font-weight="600"')) +
      k.fitted(15, top + 30, message, 16, 270);
    return { contentType: 'image/svg+xml', body: k.card(300, top + 50, `Example: ${message}`, body) };
  },
};
```

`k.text` and `k.fitted` escape their text; `k.fitted` shrinks, then shortens with an ellipsis, so long logins and titles stay inside the card. `k.m` holds the card wording in the request's language (`src/i18n/index.ts`), and `k.number` and `k.date` format for it. A data card reads its data with `calendarFor` and `requestedYear` from `src/core/calendar.ts`, offers `yearParameter`, and labels the period with `periodLabel`.

`category` is the section of the gallery the image appears in; a new one gets its heading from the name (`future-feature` becomes "Future feature").

## 2. Register it once

Import it into `src/index.ts` and add `.register(example)`. Do not edit the API handler, Worker routing, gallery, CLI or build script: they read the declaration. Then regenerate the parameter reference and add the component to the table in `README.md` (a test checks both):

```sh
npm run docs
npm run generate -- example --message "Hello" --out output/
```

## 3. Add tests

Test every supported format, parameter bounds, text escaping, long text, dependency errors, empty data, deterministic output (where applicable) and any calculation. Tests that count components or themes read the registry and the theme catalog, so adding one does not break them. List in `dataNeeds` every kind of profile data the component reads: the Worker uses it to tell whether a request will contact GitHub and so spend the client's budget. If you add a heavy component, mark it `execution: 'compute'` (always charged, and off unless the deployment allows custom rendering), and test its execution policy and its CPU and memory budget. Use explicit data semantics; never label a bounded calendar as lifetime.

## Parameter schema

| Type      | Declaration                               | Notes                                                                |
| --------- | ----------------------------------------- | -------------------------------------------------------------------- |
| `integer` | `default`, `min`, `max`                   | Safe integers only                                                   |
| `boolean` | `default`                                 | `true`/`false`/`1`/`0`, any case                                     |
| `enum`    | `default`, `values` (up to 64), `match`   | Matched in any case, normalized to the declared spelling (see below) |
| `string`  | `default`, `maxLength` (≤ 512), `pattern` | `pattern` is a Unicode regular expression the whole value must match |
| `color`   | `default` (`''` or lowercase `rrggbb`)    | Accepts `#rgb`, `rrggbb`, `rrggbbaa`, `transparent`                  |
| `set`     | `default`, `values` (up to 32, lowercase) | Comma-separated subset, normalized to declaration order              |

Every parameter also takes a `label`, an optional `group` (`content` or `style`; the gallery folds `style` away) and an optional `formats` list when it only affects some formats (it is then ignored, and left out of the cache key, for the others). Defaults must already be in normalized form, so an omitted value and an explicit default share one cache key; registration checks this. `username`, `theme`, `format`, `out`, `help` and object-prototype names are reserved. A component has at most 24 parameters; a pixel scene shares that limit with the five it inherits (`seed`, `frames`, `fps`, `start`, `bg`), which leaves 19. An `enum` of language tags declares `match: 'language'`: its values must be canonical tags (`zh-CN`, `pt-BR`), and a request may name another spelling, region or script of one of those languages (`zh_cn`, `zh-Hant`, `pt-PT`); a value outside a list is refused, naming the choices when the list is short (up to 12 values and 120 characters). Raise `revision` when the output for the same parameters changes. Avoid fetching user-supplied URLs, unescaped SVG, unbounded sizes and private data.

Requests may carry parameters a component does not know; they are ignored and never reach the render or the cache key.

## Pixel scenes

Implement the `PixelScene` interface: `width`, `height`, `advance(seconds)` and `render()` returning a fresh `Uint32Array` of little-endian RGBA words. The optional `backgroundMask()` marks the white unpainted background pixels after a render. `pixelComponent(id, title, description, factory)` gives a scene the image formats, theme and background color (`bg`, including `transparent`), seed, frame count, FPS, start time, a seamless GIF loop and the pre-render policy. The loop dissolves the end of the clip into the time before it, so give the scene an `initialTime` of a second or more (1.5 by default). `advance` has to reach the same state however the time is split into calls (`createFixedStepper` does this), or the first frame of the GIF differs from the PNG. For an asynchronous, profile-driven scene or other dimensions, use `definePixelComponent({ id, title, description, dimensions, requiresProfile, dataNeeds, create(context) })`. Profile-dependent scenes default to compute-only execution. Balote and Laundry show how to reuse the isolated rasterizer; any new adaptation must keep the applicable license and credits.

## Extension acceptance checks

The test-only component in `tests/fixtures/extension.ts` exercises signed integer, enum, boolean and string parameters. `tests/adversarial.test.ts` registers it into an independent registry and checks CLI parsing, HTTP and Worker resolution, the gallery, the manifest and default asset planning. No routing or build changes are needed for existing image formats and data capabilities; new output codecs or provider capabilities need their shared interfaces implemented. The encoded query is limited to 4,096 characters. Signed integer CLI values use `--offset=-3`. Only trusted, reviewed component modules belong in the registry.

## Themes, languages and data sources

Add a palette to `src/themes/catalog.ts`: the theme names, gallery options, manifest, docs and build variants derive from that catalog, and a test checks that its text has at least 4.5:1 contrast. Name it in the `theme` row of the README's Customize table; a test checks that every theme is listed there. Use palette tokens, never theme-name conditions, in components. Add a language to `src/i18n/index.ts` with every message of the `Messages` interface; a test checks that none is missing. Providers may implement `calendar`, `overview` or the legacy `profile` method; data must match the requested login and the selected year, and the optional contribution `summary` must be complete or absent. Use the render-scoped provider from the render context.
