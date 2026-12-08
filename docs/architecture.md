# Architecture

The registry owns component metadata and dispatch, not rendering or network logic. A component declares its supported formats and whether it needs profile data. The provider normalizes GitHub GraphQL into a transport-independent interface. The API and CLI consume the same registry.

The original Pixel Plays engine is isolated in a per-instance headless ES module, with a TypeScript declaration at its boundary. All new core, component and runtime modules are TypeScript. The upstream rasterizer preserves its original projection, shading, depth buffer, scene geometry and original gameplay physics. Each replay receives a seeded random generator. Automatic inputs replace keyboard/pointer events; elapsed time is advanced with fixed substeps. No global mutable scene state is shared between requests.

PNG uses RGBA scanlines and zlib deflate. GIF uses a median-cut palette from the initial frame and bounded LZW codes; palette quantization is lossy and the replay loops by restarting. SVG groups identical-color horizontal pixel runs into paths. Cards use XML escaping and theme tokens.

Heavy rasterization runs at build time or locally by default. The Worker serves generated assets, and caches lightweight dynamic card responses. Runtime custom GIF rendering must be explicitly enabled and capacity-tested. Future scenes can use the same encoder modules; other component types can render directly to SVG without the pixel engine.

Data is cached by normalized username and HTTP query parameters. Credentials are environment secrets; avoid privileged tokens and use external rate limiting. No database or paid infrastructure is required for local static generation.
