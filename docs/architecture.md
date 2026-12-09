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

The shared pixel component adapter advances time, exports frames, handles themes, and delegates to image encoders. The pixel adapter composites partial alpha over its selected theme. The standalone PNG encoder preserves RGBA, the SVG raster encoder preserves per-color opacity over its background, and GIF accepts opaque frames with a global median-cut color table. The GIF histogram and nearest-color memoization are capped at 32,768 bins; high-entropy sources fall back to 5-bit RGB quantization. GIF delay rounding uses cumulative timestamps to avoid systematic FPS drift. GIF has a 256-color limit and is not guaranteed seamless. Scene background masks prevent dark theme recoloring legitimate white foreground details. The renderer caps pixels, total animated pixels, frame count and output size.

## Runtime

Node handles local CLI generation and a local-only HTTP preview. Workers default to pre-rendered scene assets. Worker requests resolve through the same registry and validate before cache lookup. Cache keys normalize defaults, order, username case, and integer syntax, and include service, component and Worker deployment revisions. A deployment can override the namespace via CACHE_NAMESPACE. Cache failures are non-fatal and mismatched MIME hits are discarded. Default static assets remain available without a dynamic render limiter, including when custom rendering is enabled. Conditional GET and HEAD are supported. All dynamic cache misses must pass a Cloudflare rate-limit binding, which is approximate per location; a profile allowlist supports private-operation deployments without restricting source availability. Errors are not cached and secrets never enter render parameters.

The Worker does not require a database. Persistent cross-location data cache, global quota enforcement, historical lifetime aggregation, and production credential tests are intentionally outside the current baseline.

Asset builds stage the full set before replacing the generated directory, so an ordinary render failure does not overwrite the previous successful build. Dependency installation is locked by package-lock.json and npm ci. Concurrent publication to the same local build directory is not supported. The `dataNeeds` declaration describes built-in calendar/overview requirements; it is not an authorization boundary.

## Theme and provider extensibility (v0.4)

Theme names, palette tokens, calendar colors, snake colors and pixel backgrounds are derived from `src/themes/catalog.ts`. The palette catalog is immutable; adding Nord exercises this single source of truth. The asset planner and gallery derive variants from the catalog. A source may implement calendar, overview or the legacy combined profile method. A per-render adapter validates identity, dates, totals, language counts and colors; unsupported capabilities fail explicitly. This adapter does not authorize or sandbox arbitrary component code. The existing component discovery array is preserved; `/api/manifest` has a separately versioned discovery schema.

## Patch 0.4.1

Node HTTP requests preserve headers, including entity validators. Pre-rendered assets follow the declared component cache lifetime. Asset publication uses an exclusive directory lock and an isolated staging directory outside public assets. A failed render retains the last successful output; if rollback itself fails the previous build is preserved in the backup directory. A killed process may leave a lock requiring manual recovery. Browser checks use installed headless Chrome via DevTools, with no added project dependency. Portability CI covers Windows and macOS with Node 22 and Linux with Node 24. Local Worker checks compare each default asset byte-for-byte to its built image.
