# Notes for agents

A service and command line that draw images for GitHub profiles. `docs/architecture.md` describes the boundaries, `docs/adding-components.md` how to add an image; `README.md` maps the folders.

- Before a pull request: `npm run lint`, `npm run typecheck` and `npm test`; also `npm run test:browser` when the gallery changed, and `npm run worker:check` when the Worker or its settings did.
- `docs/parameters.md` is generated: change the parameters in the code, then run `npm run docs`.
- A push to `master` that passes CI is deployed to the live service. Work on a branch; do not run `npm run deploy` by hand.
- The Worker runs on a plan with little processor time per request. Costly drawing is pre-built by `npm run build:assets`, and `ALLOW_PIXEL_RENDER` stays `0` unless the plan is a paid one.
- The GitHub token has no scopes. It is a secret of the Worker, never in the code, a log or an error image.
- Everything in this repository is in English. A release raises only the last version number, with its entry in `CHANGELOG.md`.
