# GitHub Profile Forge

An extensible TypeScript/Node.js engine for GitHub profile README images: authentic Pixel Plays dioramas, GitHub data cards, and animated decorations. The project can generate standalone image files or serve them through Cloudflare Workers.

**Try it:** the [live gallery](https://github-profile-forge.liuzhongli.workers.dev) previews every component, lets you pick a theme and options, and copies the Markdown for your README.

<p align="center">
  <img src="https://github-profile-forge.liuzhongli.workers.dev/api/balote?format=gif&theme=light" width="360" height="280" alt="Balote: an isometric bocce court replaying a match">
  <img src="https://github-profile-forge.liuzhongli.workers.dev/api/laundry?format=gif&theme=dark" width="360" height="280" alt="Rooftop Laundry: clothes drying in the wind on a rooftop">
</p>

## Components

| ID        | Formats       | Profile data        | Description                                                       |
| --------- | ------------- | ------------------- | ----------------------------------------------------------------- |
| balote    | GIF, PNG, SVG | No                  | Original Balote isometric court and autonomous bocce replay       |
| laundry   | GIF, PNG, SVG | No                  | Original Rooftop Laundry scene, clothes, wind, and weather        |
| stats     | SVG           | Calendar + overview | Contributions, public repositories, stars, followers              |
| streak    | SVG           | Calendar            | Current/period-end and longest streak within the selected period  |
| heatmap   | SVG           | Calendar            | Contribution calendar with GitHub's source activity levels        |
| activity  | SVG           | Calendar            | Weekly contributions, including zero weeks                        |
| languages | SVG           | Overview            | Primary language distribution by non-fork public repository count |
| snake     | SVG           | Calendar            | Animated serpentine traversal of the contribution calendar        |
| typing    | SVG           | No                  | Configurable animated text banner                                 |

Balote and Laundry are autonomous scene replays, not interactive games inside README; they do not depend on profile data. They share the original software rasterizer. The snake is an independently implemented continuous traversal, not the Platane snake algorithm. Animation may restart visibly at the loop boundary. GIF color quantization is lossy when the sequence contains more than 256 colors. Simulation uses a per-scene 60 Hz fixed step; changing output FPS changes sampling rather than physics. The pixel adapter composites translucent pixels onto the selected theme for consistent PNG/SVG/GIF output.

## Local development

Requires Node.js 22.16 or newer.

```sh
npm ci
npm run typecheck
npm test
npm run test:adversarial
npm run dev
```

Open http://127.0.0.1:8787 for the metadata-driven gallery. Its controls, image formats and Markdown are generated from each component's declaration.

```sh
npm run generate -- --list
npm run generate -- laundry --help
npm run generate -- balote --format gif --out output/balote.gif
npm run generate -- laundry --theme dark --format png --start 28 --out output/laundry.png
npm run generate -- typing --text "Hello, GitHub!" --out output/hello.svg
```

GitHub data cards require a dedicated public-data token supplied as an environment variable (never in image URLs or committed files).

```sh
GITHUB_TOKEN=your_public_data_token npm run dev
GITHUB_TOKEN=your_public_data_token npm run generate -- heatmap --username Kukutx --year 2025 --out output/heatmap.svg
```

Use a token without private repository access. The service rejects a classic token when the API reports the broad `repo` scope. Fine-grained token grants cannot be reliably determined from the response, so the operator must still restrict them. GitHub may expose anonymized private contribution counts when the user has enabled that public profile setting.

## Deploy to Cloudflare Workers

```sh
npx wrangler login
# Optional: needed only for GitHub data components.
npx wrangler secret put GITHUB_TOKEN
npm run deploy
```

The build generates all declared pre-rendered assets (currently 18 images: two scenes × three themes × three formats). By default the Worker serves these without running expensive rasterization. Custom scene parameters are available locally and in CLI; a Worker can explicitly opt in with `ALLOW_PIXEL_RENDER=1` after measuring its plan's CPU and memory budget. The project does not assume a paid plan.

Dynamic profile requests use bounded, validated cache keys and completed-data caches. The Worker does not share pending upstream I/O between invocations. Its edge cache includes the deployed version and optional CACHE_NAMESPACE. Invalid cache entries or cache I/O failures are treated as misses; the limiter fails closed for dynamic misses. All uncached dynamic render requests use Cloudflare's Rate Limiting binding. Arbitrary typing banners bypass the Worker edge cache to avoid high-cardinality cache pollution. Its default budget is 30 cache misses/minute per Cloudflare location, approximate rather than a global hard quota. Set `PROFILE_ALLOWLIST` to comma-separated usernames (for example `Kukutx`) to operate a personal deployment; empty means public profile rendering. Change the rate-limiter namespace if it collides with an existing namespace in your Cloudflare account. Keep the token restricted even when using an allowlist.

```sh
npm run worker:dev
npm run worker:check
bash scripts/smoke-worker.sh
```

The final command assumes assets have already been built. It starts a local Worker and verifies real HTTP responses. The dry run and local tests are not evidence of production deployment. To validate a real GitHub token, run `GITHUB_TOKEN=your_public_data_token npm run check:github -- Kukutx`. CI also attempts the live check with its restricted installation token; that job is non-blocking because installation-token permissions can differ from a deployed public-data token.

## README integration

The public instance at `https://github-profile-forge.liuzhongli.workers.dev` can be used directly; the gallery builds these links for you. Replace the username with yours:

```md
![Balote](https://github-profile-forge.liuzhongli.workers.dev/api/balote?format=gif&theme=light)
![Laundry](https://github-profile-forge.liuzhongli.workers.dev/api/laundry?format=gif&theme=dark)
![GitHub stats](https://github-profile-forge.liuzhongli.workers.dev/api/stats?username=Kukutx&theme=dark)
![Contribution snake](https://github-profile-forge.liuzhongli.workers.dev/api/snake?username=Kukutx)
![Typing](https://github-profile-forge.liuzhongli.workers.dev/api/typing?text=Hello%20GitHub)
```

The public instance is rate limited (see above) and offers no uptime guarantee. For heavy traffic, a custom allowlist or your own token, deploy your own Worker and use its hostname instead.

Alternatively generate images locally, commit them to your profile repository, and reference relative paths. GitHub's image proxy may cache dynamic images; SVG animation support must be verified on the actual profile. Use PNG/GIF or `motion=false` where a static alternative is required.

## HTTP API

| Route                 | Result                                   |
| --------------------- | ---------------------------------------- |
| `GET /`               | Component gallery                        |
| `GET /health`         | Service version and feature availability |
| `GET /api/components` | Machine-readable component manifest      |
| `GET /api/:id`        | Component image                          |
| `HEAD /api/:id`       | Image headers without body               |

All components support `theme=light|dark|nord` and their declared `format`. Profile components require `username`. The manifest exposes every component-specific parameter, type, default and valid range. Unknown and duplicate parameters are rejected. The following are the currently supported extras:

| Component                        | Parameters                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------- |
| balote, laundry                  | `seed=0..4294967295`, `frames=2..48`, `fps=4..12`, `start=0..48` seconds beyond the default start |
| stats, streak, heatmap, activity | `year=rolling` (default) or `YYYY` (2008 through current UTC year)                                |
| snake                            | `year`, `duration=12..60`, `motion=true                                                           | false` |
| languages                        | `limit=3..10`                                                                                     |
| typing                           | `text` (80 characters), `duration=2..12`, `motion=true                                            | false` |

GitHub repository totals and stars include public owned repositories including forks; primary language counts exclude forks and repositories without a primary language. Languages are repository counts, not source-code byte proportions. Calendar statistics cover the chosen period, not lifetime activity. The current streak allows a zero contribution count today if yesterday is part of an active streak. Historical end-of-year streaks are bounded by the selected year's calendar and require a positive December 31 count. Repository pagination is bounded at 2,000 repositories; incomplete data returns an error rather than a misleading partial total.

Image routes return explicit HTTP status codes (400, 403, 404, 422, 429, 502, 503). Errors are non-cacheable. Dynamic images use ETags, and valid conditional requests can receive 304.

## Extend ProfileForge

```text
src/core/         Component contract, parameter schema, registry, statistics
src/providers/    GitHub calendar/overview adapter and bounded memoization
src/engine/       Shared original Pixel Plays rasterizer and scene adapter
src/renderers/    SVG, PNG, GIF encoders
src/components/   Independent components
src/themes/       Shared theme tokens
src/api/          Runtime-neutral HTTP, gallery and Worker adapters
src/cli.ts        Node generation from component metadata
src/server.ts     Local Node preview
scripts/          Registry-driven pre-render and Worker smoke test
tests/            Contract, provider, rendering, HTTP, security regressions
```

Add a module implementing `Component` (or use `pixelComponent`), then register it once in `src/index.ts`. API routes, parameter validation, the manifest, gallery controls, CLI flags, and pre-rendered builds discover the declaration automatically. The base supports lightweight dynamic, pre-rendered, and opt-in compute-heavy execution. For new profile-driven or different-size pixel scenes, use `definePixelComponent` with an async context-aware scene factory. See [architecture](docs/architecture.md), [extension guide](docs/adding-components.md), and [v0.3 adversarial audit](docs/audit-v0.3.md).

## Credits and license

ProfileForge is MIT licensed. The original software rasterizer and Balote/Rooftop Laundry scenes are adapted from [Pixel Plays](https://github.com/amirmushichge/pixel-plays), copyright (c) 2026 Amir Mushich, MIT. See [upstream license](LICENSES/Pixel-Plays.txt). The upstream browser UI, input, and audio were removed; automatic input and deterministic seeding were added. No upstream music or image assets are distributed.

## Verification and release policy

Run `npm ci`, `npm run typecheck`, `npm test`, and `npm run build`. The adversarial suite uses deterministic input fuzzing, synthetic upstream/edge-cache faults and a test-only extension registered through all consumer surfaces. See [v0.3 audit](docs/audit-v0.3.md) for verified scope and remaining limitations. The dependency lockfile is checked in; CI uses `npm ci` and separately checks npm advisories at high severity.

The versioned discovery endpoint `/api/manifest` exposes supported themes, formats, limits and component metadata. `/api/components` retains its existing array response. Alternate providers may implement calendar or overview independently; the render boundary validates returned data and isolates snapshots.

Patch releases increment only the final version number unless explicitly directed otherwise. The Node preview now forwards HTTP validators. Asset publication is serialized using a local lock and stages outside the public directory. If a process is killed, inspect the lock and any backup directory before recovering; do not delete the previous successful output.
