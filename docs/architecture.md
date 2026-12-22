# Architecture

## Boundary contracts

A registry entry is immutable after registration and declares its ID, category, formats, display format, dimensions, parameter schema, data dependencies, execution policy, revision, and render function. The registry validates declarations and render outputs. The component is the only layer that combines data with visualization.

The same metadata powers runtime parameter validation, canonical URL/cache keys, CLI flags, the public manifest, HTML gallery controls, and asset builds. A new component needs one registration; it must not introduce special cases in those consumers. The HTTP handler, Worker factory, CLI parser and asset planner accept an injected registry. A test-only extension verifies all these entry points and the gallery/manifest without adding component-specific routing. Registry metadata and parameter descriptors are copied, frozen and allowlisted before publication. Schema declarations are validated at registration; image structure, MIME and size are checked at rendering. Component modules are trusted source code, not sandboxed plugins.

Execution policies:

- dynamic: lightweight runtime image output.
- pre-rendered: profile-independent default parameter variants are built as static assets; non-default rendering is opt-in in Workers.
- compute: expensive runtime rendering is available locally and requires explicit Worker enablement. May depend on profile data.

## Data

The provider separates contribution calendar from repository overview. It can fetch calendar data without traversing repositories. Overview pagination counts public owned repositories and stars; primary language counts exclude forks/unclassified repositories. Profile combines both capabilities. Bounded TTL/LRU caches store cloned, completed data. Node may coalesce pending work; Worker mode does not share pending upstream operations across requests. Concurrency is capped, failures are not cached, and older completions cannot overwrite newer completed values. Upstream JSON reads are limited to 2 MiB, repository pagination has a total deadline and cap, and dates, counts, contribution levels and duplicate repository IDs are validated. Other providers can implement the same contract; legacy profile-only providers support the rolling calendar.

Calendar requests may select a historical UTC year. A returned calendar is validated for dates, duplicates, levels and matching totals. GitHub's actual contribution level determines heatmap colors; older/mock providers may fall back to locally calculated levels. Weekly grouping uses Sunday boundaries and zero-fills intervening weeks. All streaks are bounded to the requested calendar.

## Scenes and encoders

The original Pixel Plays rasterizer lives in one isolated per-instance headless ES module. Scene modules use that same renderer; each has its own state, seeded RNG and a 60 Hz fixed-step accumulator. The TypeScript PixelScene interface is the boundary; the original JavaScript algorithms are retained rather than visually reimplemented. Scene inputs replace browser keyboard/pointer interaction. No browser APIs, upstream image assets or audio are needed.

The shared pixel component adapter advances time, exports frames, handles themes, and delegates to image encoders. The pixel adapter composites partial alpha over its selected theme. The standalone PNG encoder preserves RGBA, the SVG raster encoder preserves per-color opacity over its background, and GIF accepts opaque frames with a global median-cut color table. A GIF frame stores only the rectangle that changed since the one before it, with the unchanged pixels inside it transparent; a transparent GIF clears a rectangle after showing it when something in it has to disappear. The GIF histogram and nearest-color memoization are capped at 32,768 bins; high-entropy sources fall back to 5-bit RGB quantization. GIF delay rounding uses cumulative timestamps to avoid systematic FPS drift. GIF has a 256-color limit, 255 with several frames or a transparent background. A scene is a simulation, so its last frame does not lead to its first: over the last quarter of the frames (a second at most) the adapter dissolves the clip into the frames that come just before it, pixel by pixel in an ordered pattern (`src/renderers/loop.ts`). The step from the last frame to the first is then one more step of the motion, pixels keep a color of one of the two frames instead of a blend, and the first frame still shows the scene at the start time. It needs time before the clip: a scene with an `initialTime` of 0 and `start=0` has none and repeats with a cut. When the scene itself cuts to another moment just before the clip, only the frames after that cut are used. Scene background masks prevent dark theme recoloring legitimate white foreground details. The renderer caps pixels, total animated pixels, frame count and output size.

## Runtime

Node handles local CLI generation and a local-only HTTP preview. Workers default to pre-rendered scene assets. Worker requests resolve through the same registry and validate before cache lookup. Cache keys normalize defaults, order, username case, and integer syntax, and include service, component and Worker deployment revisions. A deployment can override the namespace via CACHE_NAMESPACE. Cache failures are non-fatal and mismatched MIME hits are discarded. A Worker render, with any GitHub load in it, and its cache write run under `waitUntil`, so a client that disconnects does not cancel them (Workers allow up to 30 seconds more); the load's data stays in memory and the image goes into the edge cache. Default static assets remain available without a dynamic render limiter, including when custom rendering is enabled. Conditional GET and HEAD are supported. Cache misses that cost (a profile not yet in the isolate's memory, a compute-heavy or custom pixel render) must pass a Cloudflare rate-limit binding, keyed per client address (IPv6 per /64, IPv4-mapped IPv6 as IPv4) and approximate per location, with an optional ceiling for all clients together (GLOBAL_LIMITER) so many addresses cannot use up the GitHub token; cards redrawn from data already in memory and light components such as the typing banner are free, so browsing the gallery cannot exhaust a client's budget; a profile allowlist supports private-operation deployments without restricting source availability. Errors are not cached and secrets never enter render parameters.

The Worker does not require a database. Persistent cross-location data cache, global quota enforcement, historical lifetime aggregation, and production credential tests are intentionally outside the current baseline.

Asset builds stage the full set before replacing the generated directory, so an ordinary render failure does not overwrite the previous successful build. Dependency installation is locked by package-lock.json and npm ci. Concurrent publication to the same local build directory is not supported. The `dataNeeds` declaration describes built-in calendar/overview requirements; it is not an authorization boundary.

## Theme and provider extensibility (v0.4)

Theme names, palette tokens, calendar colors, snake colors and pixel backgrounds are derived from `src/themes/catalog.ts`. The palette catalog is immutable; adding Nord exercises this single source of truth. The asset planner and gallery derive variants from the catalog. A source may implement calendar, overview or the legacy combined profile method. A per-render adapter validates identity, dates, totals, language counts and colors; unsupported capabilities fail explicitly. This adapter does not authorize or sandbox arbitrary component code. The existing component discovery array is preserved; `/api/manifest` has a separately versioned discovery schema.

## Patch 0.4.1

Node HTTP requests preserve headers, including entity validators. Pre-rendered assets follow the declared component cache lifetime. Asset publication uses an exclusive directory lock and an isolated staging directory outside public assets. A failed render retains the last successful output; if rollback itself fails the previous build is preserved in the backup directory. A lock left by a killed build on the same machine is recovered automatically (see 0.4.3). Browser checks use installed headless Chrome via DevTools, with no added project dependency. Portability CI covers Windows and macOS with Node 22 and Linux with Node 22 and 24; the main job runs Node 26. Local Worker checks compare each default asset byte-for-byte to its built image, and send one data request with an invalid token, so a request the Workers runtime refuses before it reaches GitHub fails CI (0.4.4).

## Customization and robustness (0.4.3)

Cards share one kit (`src/components/kit.ts`): common parameters (color overrides, five level colors, custom or hidden title, language, border, corner radius) and the render helpers that apply them. Two parameter types were added: `color` and `set`, both normalized so equal requests share a cache key; a parameter may name the formats it affects and is ignored for the others. Choices match in any case. Parameters a component does not declare are ignored rather than rejected, so cache-busting suffixes work; they never reach the cache key.

`theme=auto` renders the light and dark variants with one render-scoped provider and merges them into one SVG switched by `prefers-color-scheme`; ids of the dark copy are renamed so references stay inside each copy. Raster formats need two images and a `<picture>` element instead.

Text width is estimated per grapheme cluster (`Intl.Segmenter`): East Asian wide characters and emoji count one em, so accents, Cyrillic and emoji sequences are measured as readers see them. Titles and labels shrink, then shorten with an ellipsis, to fit their card.

GitHub's image proxy (camo) replaces any non-2xx response with a broken image. Error images therefore go to camo with status 200, `no-store`, and the real status in `X-ProfileForge-Status`; other clients get the real status. Error cards use the requested theme and wrap their message.

The GitHub provider reads contribution totals by kind from the same collection query (no extra request). A rejected token is reported as needing replacement, and a 403 is a rate limit only with a rate-limit header or message (otherwise a refusal); rate limits wait for `Retry-After` (seconds or an HTTP date) or the quota reset; a repository count that changes between pages asks for a retry.

Card wording lives in `src/i18n/index.ts` (eleven languages; numbers and dates through `Intl`). `docs/parameters.md` is generated from the registry, and a test keeps it, the README tables and the version in step.
