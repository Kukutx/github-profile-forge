# v0.2 audit

This is a scoped code and regression review, not a proof that no defects remain.

| v0.1 issue                                                | v0.2 change                                                                                     |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Hard-coded Balote ID in routing, gallery, build and cache | Registry-driven metadata and execution policy                                                   |
| Scene-specific duplicated renderer                        | Shared headless rasterizer, typed scene contract, second upstream scene                         |
| Fixed global seed/frames parameters                       | Per-component typed schemas shared by CLI, API and gallery                                      |
| Unnormalized cache keys, arbitrary unknown parameters     | Strict query validation, canonical defaults and release/revision keys                           |
| Unbounded expensive runtime exposure                      | Pre-rendered defaults, opt-in compute, pixel/frame/output limits                                |
| No enforced Worker limit                                  | Rate-limiter binding for all dynamic cache misses; optional profile allowlist                   |
| All profile cards fetched repository pages                | Independent calendar and overview data access and caches                                        |
| Locally estimated heatmap colors                          | Source contribution-level enum where supplied                                                   |
| No calendar period choice                                 | Rolling year or explicit supported historical year                                              |
| Ambiguous language or streak semantics                    | Repository-count language distribution and period-bounded streak labeling                       |
| GIF palette lost a color and ignored later frames         | Across-frame palette, exact dominant color, bounded typed buffer                                |
| Dark theme replaced all white pixels                      | Original-scene depth-derived background masks                                                   |
| Invalid XML control characters                            | XML code-point sanitization and escaping                                                        |
| No conditional request support                            | ETag, conditional GET and HEAD                                                                  |
| Unit tests only                                           | Extension-contract tests, renderer round-trip tests, Worker dry-run and local HTTP smoke checks |

## Remaining verification and limitations

- Production GitHub token, public-only grant, and live GraphQL response have not been tested with production credentials.
- No authenticated Cloudflare deployment or remote CPU/memory/load measurement has been performed.
- GitHub README/Camo presentation of the animated SVGs remains to be verified on a real deployed profile.
- Pixel scenes are autonomous loops, not playable in README; loop seams may be visible.
- GIF quantization can differ from PNG/SVG where there are more than 256 colors. The original rasterizer remains JavaScript behind TypeScript interfaces.
- Annual statistics are not lifetime statistics. The language widget measures primary language by repository count, not bytes.
- Repository pagination and renderer budgets intentionally reject oversized work; limits are documented.
- Cloudflare rate limiting is approximate and per location, not a strict global token budget. Production multi-region abuse protection is not proven.
- Direct dependency versions are pinned; a committed lockfile is still needed for exact transitive dependency reproducibility.
