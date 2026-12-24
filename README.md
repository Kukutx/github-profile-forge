# GitHub Profile Forge

Images for your GitHub profile README: GitHub statistics, streaks, a contribution calendar, a contribution snake, typing banners, and two animated pixel-art scenes. Use the public instance, host your own on Cloudflare Workers, or generate files with the command line.

**Try it:** the [live gallery](https://github-profile-forge.liuzhongli.workers.dev) previews every image, lets you choose a theme, colors, language and options, and copies the Markdown for your README.

<p align="center">
  <img src="https://github-profile-forge.liuzhongli.workers.dev/api/balote?format=gif&theme=light" width="360" height="280" alt="Balote: an isometric bocce court replaying a match">
  <img src="https://github-profile-forge.liuzhongli.workers.dev/api/laundry?format=gif&theme=dark" width="360" height="280" alt="Rooftop Laundry: clothes drying in the wind on a rooftop">
</p>

## Quick start

1. Open the [gallery](https://github-profile-forge.liuzhongli.workers.dev), type your GitHub username and pick a theme.
2. Adjust the options of an image, then press **Copy Markdown**.
3. Paste the Markdown into your profile README (the repository named after your username).

```md
![GitHub stats](https://github-profile-forge.liuzhongli.workers.dev/api/stats?username=YOUR_NAME&theme=auto)
![Streak](https://github-profile-forge.liuzhongli.workers.dev/api/streak?username=YOUR_NAME&theme=auto)
![Contribution snake](https://github-profile-forge.liuzhongli.workers.dev/api/snake?username=YOUR_NAME&theme=dark)
![Typing](https://github-profile-forge.liuzhongli.workers.dev/api/typing?lines=Hello%2C%20GitHub!;Nice%20to%20meet%20you&cursor=true)
```

`theme=auto` follows the reader's light or dark mode. The public instance is rate limited and has no uptime guarantee; for steady traffic, [host your own](#host-your-own).

## Images

| Image       | Formats       | Needs a username | What it shows                                                                                                              |
| ----------- | ------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `stats`     | SVG           | Yes              | Contributions (also by kind: commits, pull requests, issues, reviews), repositories, stars, followers; you choose the rows |
| `streak`    | SVG           | Yes              | Total contributions, current and longest streak, with their dates                                                          |
| `heatmap`   | SVG           | Yes              | The contribution calendar with month and weekday labels                                                                    |
| `activity`  | SVG           | Yes              | Weekly contributions as bars, including empty weeks                                                                        |
| `languages` | SVG           | Yes              | Primary languages by number of repositories; list or compact layout                                                        |
| `snake`     | SVG           | Yes              | A snake that eats its way through the contribution calendar                                                                |
| `typing`    | SVG           | No               | Text typed out, one or several lines in turn, with an optional cursor                                                      |
| `balote`    | GIF, PNG, SVG | No               | Pixel-art bocce game on a sand court, replayed automatically                                                               |
| `laundry`   | GIF, PNG, SVG | No               | Pixel-art rooftop with washing in the wind                                                                                 |

## Customize

Every parameter, with its accepted values and default, is listed in [docs/parameters.md](docs/parameters.md) (generated from the code). The common ones:

| Parameter                                        | Effect                                                                                                      |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `theme`                                          | `light`, `dark`, `dimmed`, `nord`, `dracula`, `tokyonight`, `gruvbox`, `catppuccin`, `solarized`, or `auto` |
| `bg`, `fg`, `muted`, `border`, `accent`, `snake` | Override one color: `0969da`, `#09d`, or `transparent`                                                      |
| `levels`                                         | Five contribution colors, comma-separated, from none to most                                                |
| `title`, `hide_title`                            | Your own title, or none                                                                                     |
| `locale`                                         | Language of the card: `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `de`, `fr`, `es`, `it`, `pt-BR`, `ru`             |
| `hide_border`, `radius`                          | Frame of the card                                                                                           |
| `year`                                           | `rolling` (the past year, default) or a calendar year such as `2025`                                        |

Some examples of what each image adds:

- `stats?show=commits,pull_requests,reviews,stars` shows only those rows, always in the same order.
- `languages?limit=8&exclude=html,css&layout=compact`
- `streak?dates=false`, `heatmap?labels=false`
- `typing?lines=First;Second;Third&pause=2&cursor=true&font=sans-serif&center=true&width=600`
- `typing?text=Hello&repeat=false` types the text once and keeps it.
- `balote?format=gif&bg=transparent&seed=7`; GIFs loop without a jump, and `loop=false` gives the plain clip.

Choices from a list match in any case (`theme=Dark` works). `locale` also takes other spellings and regions of a language, such as `zh`, `zh_TW`, `zh-Hant`, `pt` or `en-US`, and the `cn` and `kr` of github-readme-stats. Parameters an image does not know are ignored, so you can add `&v=2` to make GitHub fetch it again.

### Notes for GitHub READMEs

- GitHub serves README images through its image proxy, which caches them for a while. Data cards are cached for up to 15 minutes, other images for up to an hour; add or change a dummy parameter such as `&v=2` to make GitHub fetch again (the service's own copy still expires on that schedule).
- When an image cannot be made (a wrong username, a typo in a value), it still shows a small card with the reason, in your theme, instead of a broken image.
- For PNG and GIF, use a `<picture>` element to switch between a light and a dark image; the gallery writes it for you when the theme is `auto`.
- Animated SVG plays in GitHub READMEs. Readers who ask their system for reduced motion see a still image; `motion=false` makes it still for everyone.

## Host your own

The service runs on Cloudflare Workers (the free plan is enough for personal use).

```sh
npm ci
npx wrangler login
npx wrangler secret put GITHUB_TOKEN   # only for the data cards; see below
npm run deploy
```

For the data cards, create a [classic personal access token](https://github.com/settings/tokens) **with no scopes**: it can read public profiles and nothing else. The service refuses a token with the broad `repo` scope. A fine-grained token works too, but its access cannot be checked from the API, so give it public read-only access only. When GitHub rejects the token, images say that `GITHUB_TOKEN` needs replacing.

Settings, in `wrangler.jsonc` under `vars`:

| Setting              | Default   | Meaning                                                                                         |
| -------------------- | --------- | ----------------------------------------------------------------------------------------------- |
| `PROFILE_ALLOWLIST`  | (empty)   | Comma-separated usernames allowed on data cards; empty allows everyone                          |
| `DEFAULT_USERNAME`   | `Kukutx`  | Username the gallery fills in; empty falls back to the first allowlist entry, then to none      |
| `ALLOW_PIXEL_RENDER` | `0`       | `1` renders custom pixel-scene options on request; `0` serves only the pre-built default scenes |
| `CACHE_NAMESPACE`    | `default` | Change it to start with an empty edge cache                                                     |

Custom pixel scenes take from about 0.1 seconds of CPU (SVG, PNG) to over a second (GIF) each, far more than the free plan's 10 ms per request: set `ALLOW_PIXEL_RENDER` to `1` only on the Workers Paid plan.

Images are cached at the edge (Cloudflare documents this cache for Workers on a custom domain). Only work that costs is rate limited: fetching a profile that is not in memory yet, and custom pixel renders. Each client gets 30 per minute (per address, IPv6 per /64, at each Cloudflare location; `RENDER_LIMITER`) and all clients together 120 per minute (`GLOBAL_LIMITER`, optional). Redrawing a loaded profile in another theme, language or color, the typing banner and the default pixel scenes are free; the scenes are built at deploy time, in every theme and format. Both limits are set in `wrangler.jsonc` under `ratelimits`; change a `namespace_id` if it collides with another limiter in your account.

Check a deployment locally before publishing:

```sh
npm run worker:dev          # the Worker on http://127.0.0.1:8787
npm run worker:check        # a dry-run build
bash scripts/smoke-worker.sh   # real HTTP checks against a local Worker (build assets first; reaches api.github.com once)
GITHUB_TOKEN=your_token npm run check:github -- your-username   # the token against GitHub
```

### Deploy from GitHub Actions

`.github/workflows/deploy.yml` deploys `master` once CI has passed on it, checks the live service with `scripts/check-live.sh` (the version and Worker version id on `/health` and, when a GitHub token is configured, a stats card) and rolls back to the version that was live before if the deploy or the check fails, times out or is cancelled. It deploys only master's current head. It needs two secrets in a GitHub environment named `production` that only `master` may use (Settings → Environments → production → Deployment branches: `master`): `CLOUDFLARE_API_TOKEN`, a custom API token with **Workers Scripts: Edit** and **Account Settings: Read** on your account only, and `CLOUDFLARE_ACCOUNT_ID`. Without them it deploys nothing, so forks are not affected. Set the repository variable `DEPLOY_URL` if the service is not on `workers.dev`. To deploy by hand: Actions → Deploy → Run workflow.

## What the numbers mean

- Calendar numbers cover the chosen period (the past year, or one calendar year), not the whole account history.
- The current streak still counts when today has no contribution yet but yesterday did. A past year's streak ends at December 31.
- Repository totals and stars count public repositories you own, forks included. Languages count non-fork repositories by their primary language; they are repository counts, not code size.
- Private contributions appear only as a number, and only when the user shows them on their profile.
- At most 2,000 repositories are read; a profile with more gets an error rather than a wrong total.

## HTTP API

| Route                 | Result                                         |
| --------------------- | ---------------------------------------------- |
| `GET /`               | The gallery                                    |
| `GET /health`         | Version and which features are available       |
| `GET /api/components` | Machine-readable list of images and parameters |
| `GET /api/manifest`   | Versioned manifest: themes, formats, limits    |
| `GET /api/:id`        | An image; `HEAD` gives its headers             |

Errors use the usual status codes (400 bad input, 403 not allowed here, 404 no such user, 422 option disabled here, 429 rate limited, 502/503 GitHub or service problem), are never cached, and come as an image with the reason. GitHub's image proxy turns any error status into a broken image, so for it the image is sent with status 200 and the real status in `X-ProfileForge-Status`. Images carry ETags and answer conditional requests with 304.

## Command line

Requires Node.js 22.16 or newer.

```sh
npm ci
npm run generate                      # list the images
npm run generate -- typing --help     # parameters of one image
npm run generate -- typing --lines "Hello;World" --cursor --out output/
npm run generate -- balote --format gif --bg transparent --out output/balote.gif
GITHUB_TOKEN=your_token npm run generate -- heatmap --username your-name --year 2025 --theme dracula
```

Boolean options can be given alone (`--cursor`) or negated (`--no-motion`). Mistakes are reported in one line with exit code 2.

## Development

```sh
npm ci
npm run dev           # gallery and API on http://127.0.0.1:8787
npm run lint          # Biome
npm run typecheck
npm test              # unit, contract, adversarial and HTTP tests
npm run test:browser  # the gallery in headless Chrome (finds Chrome, or set CHROME_BIN)
npm run docs          # regenerate docs/parameters.md after changing parameters
```

```text
src/core/         Component contract, parameters, registry, statistics
src/components/   The images; kit.ts holds what cards share
src/providers/    GitHub data and caching
src/engine/       Pixel-art rasterizer and scene adapter
src/renderers/    SVG, PNG and GIF encoders, text measurement
src/themes/       Theme palettes
src/i18n/         Card wording in eleven languages
src/api/          HTTP handler, gallery, Worker and Node adapters
scripts/          Asset build, docs, Worker smoke test, browser check
tests/            Tests
```

A new image is one module registered in `src/index.ts`: routes, parameter checks, the gallery, the CLI, the manifest, the docs and the pre-built assets pick it up. See the [extension guide](docs/adding-components.md) and the [architecture](docs/architecture.md).

## Credits and license

MIT licensed. The software rasterizer and the Balote and Rooftop Laundry scenes are adapted from [Pixel Plays](https://github.com/amirmushichge/pixel-plays), copyright (c) 2026 Amir Mushich, MIT; see the [upstream license](LICENSES/Pixel-Plays.txt). Its browser UI, input and audio were removed and automatic play with deterministic seeding was added; no upstream music or image assets are distributed. The snake is an independent implementation, not the Platane snake algorithm.

Releases raise only the last version number unless decided otherwise; changes are listed in the [changelog](CHANGELOG.md).
