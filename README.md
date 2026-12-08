# GitHub Profile Forge

An extensible TypeScript component engine for GitHub profile READMEs. Pixel dioramas are rendered from the original Pixel Plays software rasterizer rather than approximated with vector shapes.

## Components

| ID | Formats | Description |
| --- | --- | --- |
| balote | GIF, PNG, SVG | Original Balote isometric court, characters, shadows and autonomous replay |
| stats | SVG | Past-year contributions, public repositories, stars, followers |
| streak | SVG | Current and longest streak within the past-year calendar |
| heatmap | SVG | Past-year contribution calendar |
| activity | SVG | Weekly contribution totals |

Balote is an autonomous pixel animation, not an interactive game in README. It is not driven by GitHub activity. GIF uses a limited palette; PNG and SVG preserve the raster colors. The dark theme changes the background, not the original scene palette.

## Local development

Requires Node.js 22.16 or newer.

```sh
npm install
npm run typecheck
npm test
npm run dev
```

Open http://127.0.0.1:8787 for the gallery and copyable Markdown. Pixel rendering does not require credentials. Data cards use a GitHub GraphQL token supplied through the environment:

```sh
GITHUB_TOKEN=your_public_data_token npm run dev
npm run generate -- balote --format gif --out output/balote.gif
npm run generate -- balote --format png --theme dark --out output/balote.png
npm run generate -- stats --username Kukutx --out output/stats.svg
```

Use a dedicated token without access to private repositories, not a privileged personal token. GitHub may expose anonymized private contribution counts when a user enables that profile setting. The service must not be configured with a token that can access private contribution details. The provider requests only public owned repositories; repository totals and stars exclude private repositories. Contribution metrics cover the API's default past-year calendar and are not lifetime metrics.

## Cloudflare Workers

```sh
npx wrangler login
npx wrangler secret put GITHUB_TOKEN
npm run deploy
```

The build generates six pre-rendered Balote assets (light/dark × GIF/PNG/SVG). The Worker serves these by default, rather than doing expensive rasterization on every request. Default pixel assets do not require a GitHub token. GraphQL cards are generated on demand, with an in-memory provider cache and Cloudflare Cache API. Use a Worker rate limit at the account/zone level before exposing a public token-backed service. Cache is best-effort and not a substitute for rate limiting.

For local development use `npm run worker:dev`. Custom seed/frame-count rendering is enabled on the Node server and CLI; on Workers it is explicitly opt-in via `ALLOW_PIXEL_RENDER=1` and may require a paid plan. Do not enable it until CPU and abuse limits have been measured. Default pre-rendered routes work with `seed=1` and `frames=32`.

## README integration

Replace the example host with your deployed Worker hostname:

```md
![Balote](https://your-worker.example/api/balote?format=gif&theme=light)
![GitHub stats](https://your-worker.example/api/stats?username=Kukutx&theme=dark)
![Streak](https://your-worker.example/api/streak?username=Kukutx)
![Heatmap](https://your-worker.example/api/heatmap?username=Kukutx)
```

Alternatively commit CLI-generated PNG/GIF/SVG assets to your profile repository and reference relative paths. GitHub image proxy caching can delay updates.

### API

- `GET /`: interactive preview/configuration gallery
- `GET /health`: health check
- `GET /api/components`: component metadata
- `GET /api/:id`: render a component
- Parameters: `username` (data cards), `theme=light|dark`, `format=svg|png|gif`, `seed=0..4294967295`, `frames=2..48` (Balote).

## Architecture

```text
src/core/        Component contract, registry, options, statistics
src/providers/   GitHub data adapter and cache
src/engine/      Isolated original Pixel Plays rasterizer/scene
src/renderers/   PNG, GIF, SVG serializers
src/components/  Independent modules
src/themes/      Shared card themes
src/api/         Runtime-neutral HTTP handler, gallery, Worker adapter
src/cli.ts       Local generation
src/server.ts    Node preview server
scripts/         Pre-rendered assets build
tests/           Automated tests
```

To add a component, implement the `Component` interface in `src/core/types.ts`, declare supported formats and data requirements, and register it in `src/index.ts`. Renderers and providers are independently reusable. New scene modules should expose deterministic frame generation with no browser globals; do not make the core depend on Cloudflare. See [architecture notes](docs/architecture.md).

## Credits and license

ProfileForge is MIT licensed. The ported rasterizer and Balote game are derived from [Pixel Plays](https://github.com/amirmushichge/pixel-plays), copyright (c) 2026 Amir Mushich, MIT. See [upstream license](LICENSES/Pixel-Plays.txt). Browser UI, input handling and audio were removed; automatic input and deterministic random seeding were added. No upstream music or image assets are distributed.
