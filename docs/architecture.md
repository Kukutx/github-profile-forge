# Architecture

## Boundary contracts

A registry entry is immutable after registration and declares its ID, category, formats, display format, dimensions, parameter schema, data dependencies, execution policy, revision, and render function. The registry validates declarations and render outputs. The component is the only layer that combines data with visualization.

The same metadata powers runtime parameter validation, canonical URL/cache keys, CLI flags, the public manifest, HTML gallery controls, and asset builds. A new component needs one registration; it must not introduce special cases in those consumers. The HTTP handler accepts an injected registry for testing or embedding. Metadata revision and service release participate in the Worker cache key.

Execution policies:
- dynamic: lightweight runtime image output.
- pre-rendered: profile-independent default parameter variants are built as static assets; non-default rendering is opt-in in Workers.
- compute: expensive runtime rendering is available locally and requires explicit Worker enablement. May depend on profile data.

## Data

The provider separates contribution calendar from repository overview. It can fetch calendar data without traversing repositories. Overview pagination counts public owned repositories and stars; primary language counts exclude forks/unclassified repositories. Profile combines both capabilities. Bounded LRU promise caches share concurrent work, and failures are evicted. Other providers can implement the same contract; legacy profile-only providers support the rolling calendar.

Calendar requests may select a historical UTC year. A returned calendar is validated for dates, duplicates, levels and matching totals. GitHub's actual contribution level determines heatmap colors; older/mock providers may fall back to locally calculated levels. Weekly grouping uses Sunday boundaries and zero-fills intervening weeks. All streaks are bounded to the requested calendar.

## Scenes and encoders

The original Pixel Plays rasterizer lives in one isolated per-instance headless ES module. Scene modules use that same renderer; each has its own state, seeded RNG and update loop. The TypeScript PixelScene interface is the boundary; the original JavaScript algorithms are retained rather than visually reimplemented. Scene inputs replace browser keyboard/pointer interaction. No browser APIs, upstream image assets or audio are needed.

The shared pixel component adapter advances time, exports frames, handles themes, and delegates to image encoders. PNG preserves RGBA, SVG uses same-color pixel runs, GIF uses a global median-cut color table across all bounded frames with exact dominant background and legal 9-bit LZW dictionary reset codes. GIF has a 256-color limit and is not guaranteed seamless. Scene background masks prevent dark theme recoloring legitimate white foreground details. The renderer caps pixels, total animated pixels, frame count and output size.

## Runtime

Node handles local CLI generation and a local-only HTTP preview. Workers default to pre-rendered scene assets. Worker requests resolve through the same registry and validate before cache lookup. Cache keys normalize default values, order, username case, and integer syntax. Conditional GET and HEAD are supported. Profile and expensive cache misses must pass a Cloudflare rate-limit binding, which is approximate per location; a profile allowlist supports private-operation deployments without restricting source availability. Errors are not cached and secrets never enter render parameters.

The Worker does not require a database. Persistent cross-location data cache, global quota enforcement, historical lifetime aggregation, and production credential tests are intentionally outside the current baseline.
