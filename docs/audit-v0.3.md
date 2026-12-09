# v0.3.0 adversarial and extension audit

This is a scoped, reproducible regression audit, not a certification that all defects or security vulnerabilities have been eliminated. Tests use local inputs, controlled mock services and a normal live GitHub public-data integration check; no external service was targeted with adversarial traffic.

## Findings and remediation

| Boundary        | Finding                                                                                                   | Remediation                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Registry        | Reserved route IDs, invalid runtime declarations, accidental internal metadata exposure                   | Reject invalid IDs, policies, schemas, revisions and dimensions; copy/freeze allowlisted public fields    |
| Request/CLI     | Signed values rejected, duplicate CLI flags, canonical query inflation                                    | Shared signed integer parsing, duplicate detection, default omission and encoded query budgets            |
| Renderer        | Invalid output could appear successful; mutable scene frame reused                                        | Validate image MIME, signatures, size and basic SVG structure; copy raster frames                         |
| Cache           | Pending loads could be shared across Worker requests; cached objects could be changed by later components | Completed-value cache in Worker mode, bounded concurrency, cloned values, generation ordering             |
| Edge runtime    | Stale deployment cache, wrong-type cache hits, cache failures, static assets needlessly gated             | Versioned cache namespace, MIME validation, best-effort cache, static path independent of dynamic limiter |
| Upstream        | Unbounded response reads, duplicate repository nodes, inconsistent counts and enum values                 | 2 MiB JSON budget, total operation deadline, bounded pages/nodes and validation                           |
| GIF             | Large distinct-color map and palette memo could consume excessive memory                                  | 32,768-bin histogram/memo cap, 8 million animated-pixel budget, high-entropy fallback                     |
| Simulation      | Output frame sampling changed physics; constant GIF rounding changed total duration                       | Fixed-step per-scene accumulation and cumulative GIF delay rounding                                       |
| Alpha           | Transparent custom raster colors differed by output format                                                | Shared opaque theme compositing at pixel-adapter boundary                                                 |
| Builds          | Old output removed before a successful new render                                                         | Stage full asset set, then replace generated directory                                                    |
| Reproducibility | Transitive dependencies not locked                                                                        | Commit actual npm-generated lockfile, use npm ci, scan dependency advisories                              |

## Verification commands

```sh
npm ci
npm run typecheck
npm test
npm run test:adversarial
npm run build:assets
npm run worker:check
bash scripts/smoke-worker.sh
npm audit --audit-level=high
```

The adversarial suite includes a fixed-seed corpus of 2,000 parameter cases with canonicalization assertions, invalid runtime schemas, XML escaping, encoder resource boundaries, cache TTL/LRU/mutation/concurrency and fault injection, upstream malformed JSON and duplicate data. The test-only extension is not registered in production. It validates one-registration extensibility across the registry, CLI, manifest, gallery, HTTP, Worker and asset planner. Raster regression tests include the v0.1.0 Balote preview hash, sampling-frequency invariance, GIF round-trip, high-color inputs and opacity. The live GitHub job checks normal public profile data using a restricted installation token.

## Remaining scope and limits

- No production Cloudflare account deployment, distributed load test, real multi-region quota test, or GitHub README/Camo animation verification.
- Cloudflare Rate Limiting is approximate per location; completed-value caching is per isolate and the Cache API is best effort. Concurrent cache misses in different requests/locations can still duplicate upstream work.
- The API is designed for trusted source-level extensions, not arbitrary uploaded scripts or sandboxed third-party code. The structural SVG check is not a general-purpose SVG sanitizer.
- The built-in public API supports SVG, PNG and GIF, light/dark themes, and GitHub calendar/overview capabilities. New codecs, theme families or provider capabilities require shared interface work; normal components within these contracts do not require new routing.
- The original rasterizer remains JavaScript behind TypeScript interfaces. GIF quantization can be lossy, and autonomous loop boundaries may be visible.
- History is annual, not lifetime. Public-profile data semantics depend on GitHub and token scope. A live installation-token test does not verify the production token or its grants.
- Dependency advisories change over time. An audit scan is limited to the advisory database and locked dependency graph at execution time.
- Local concurrent builds to the same output directory, production compute-heavy scene performance, and distributed cache invalidation have not been stress-tested.
