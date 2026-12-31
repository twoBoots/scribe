# Specification: Documentation Site (`docs-site`)

## Overview
Defines the VitePress documentation site for `@twoBoots/scribe` (`useScribe`), its required content sections, prose voice constraints, interactive demo behaviour, local developer scripts, and automated GitHub Pages deployment.

## Requirements

### Site Build & Navigation
- GIVEN the VitePress configuration under `docs/.vitepress/config.ts`
  WHEN `npm run docs:build` is executed
  THEN the static site compiles cleanly to `docs/.vitepress/dist` with base path `/scribe/` and zero dead internal links.

- GIVEN the repository `package.json`
  WHEN a developer inspects the npm scripts
  THEN `docs:dev`, `docs:build`, and `docs:preview` are defined and invoke VitePress against the `docs` directory.

- GIVEN a visitor navigating the documentation site
  WHEN the sidebar and top navigation are rendered
  THEN direct links exist for Getting Started, Core API (`createScribe`), TinyASR Assets & Caching, Context Biasing, Vue Guide, React Guide, Svelte Guide, Error Codes & Troubleshooting, and the Interactive Demo.

### Required Content Coverage
- GIVEN a developer reading the Getting Started guide
  WHEN they follow the setup instructions
  THEN they find installation commands for `@twoBoots/scribe`, browser requirements, and a minimal copy-pasteable TypeScript example.

- GIVEN a developer reading the Core API reference
  WHEN they inspect `createScribe`
  THEN `ScribeOptions`, `ScribeContext`, `ScribeStartOptions`, `ScribeTranscribeOptions`, `ScribeState`, `ScribeStatus`, `DownloadProgress`, `TranscriptSegment`, `TranscriptionResult`, and all controller methods (`getState`, `subscribe`, `load`, `start`, `stop`, `transcribe`, `setContext`, `reset`, `destroy`) are documented with accurate TypeScript signatures.

- GIVEN a developer reading the Context Biasing guide
  WHEN they configure domain terminology or brand names
  THEN the guide documents TinyASR's three context slots (`title`, `description`, `caption`), automatic BPE single-piece word filtering, `score` biasing strength (default `1.5`), clearing with `null`, live mid-session updates via `setContext`, and per-call overrides on `start` and `transcribe`.

- GIVEN a developer reading the TinyASR WASM & Model Hosting and Caching guide
  WHEN they configure self-hosted assets
  THEN the guide documents `wasmUrl`, `modelUrl`, `vadUrl`, `workerUrl`, CORS and cross-origin isolation considerations, browser Cache API storage (`cache`, `cacheName`), cache fallback behaviour, and streaming download progress.

- GIVEN a developer reading the Framework Guides
  WHEN they open the Vue, React, or Svelte guide
  THEN each page provides copy-pasteable TypeScript examples for `useScribe` showing reactive state, lifecycle cleanup, and error handling.

- GIVEN a developer reading the Error Codes & Troubleshooting reference
  WHEN they look up `ScribeError` or `isScribeError`
  THEN every `ScribeErrorCode` (`UNSUPPORTED_ENVIRONMENT`, `PERMISSION_DENIED`, `ASSET_LOAD_FAILED`, `ENGINE_INIT_FAILED`, `TRANSCRIPTION_FAILED`, `INVALID_STATE`) is documented with its cause and concrete recovery steps.

### Voice & Prose Standards
- GIVEN any Markdown documentation file under `docs/`
  WHEN automated documentation validation runs
  THEN the file contains zero em-dashes (`\u2014`), zero kill-list marketing phrases, and uses Australian English (`-ise` spelling) in prose.

### Interactive Demo
- GIVEN a visitor opening the Interactive Demo page in a browser
  WHEN they trigger the simulated transcription flow
  THEN the embedded demo uses `createScribe` to demonstrate live state transitions (`idle`, `loading` with progress, `ready`, `listening` with partial and final transcripts) without requiring external TinyASR binary downloads.

- GIVEN a visitor providing custom `wasmUrl` and `modelUrl` values in the Interactive Demo
  WHEN they switch to live mode and start capture or transcribe audio
  THEN the demo configures `createScribe` with the supplied URLs and surfaces typed `ScribeError` messages on failure.

- GIVEN `npm run docs:build` running in Node.js (SSR)
  WHEN the Interactive Demo page is statically rendered
  THEN the build succeeds without referencing browser-only globals during SSR.

- GIVEN the Interactive Demo is in live or simulated mode and the model finishes loading (`isReady: true`)
  WHEN the demo renders its action controls
  THEN the Load Model button is hidden so only active transcription and reset controls remain visible.

- GIVEN the Interactive Demo has loaded a model and the visitor edits `wasmUrl`, `modelUrl`, `vadUrl`, or switches mode
  WHEN the controller rebuilds in `idle` state
  THEN the Load Model button reappears and all asset indicators reset to their initial state.

- GIVEN the Interactive Demo displays WASM, Model, and VAD load indicators
  WHEN asset loading progresses from `idle` through `loading` to `loaded` (or fails with an error, or `vadUrl` is blank)
  THEN each indicator updates its visual state (`idle`, `loading`, `loaded`, `error`, or `skipped`) with distinct colour styling and readable status text.

- GIVEN a visitor running a long listening session in the Interactive Demo (simulated or live mode)
  WHEN sentences are committed by VAD or rewritten by the model during the session
  THEN Clean mode displays a chronological history of completed sentences as they arrive with the active live partial pinned below.

- GIVEN a visitor toggles Full mode in the Interactive Demo
  WHEN transcription events arrive or have already been recorded in the session
  THEN the demo displays an interleaved timeline of all model and VAD events (`partial`, `commit`, `replace`, `final`) with distinct event badges, source labels, timestamps, and incomplete or superseded partial transcripts.

- GIVEN a visitor opening the Interactive Demo
  WHEN they expand the Context Biasing panel and enter `title`, `description`, `caption`, or `score`
  THEN they can apply or clear context biasing before starting a session or live mid-session while listening.

### Automated GitHub Pages Deployment
- GIVEN the GitHub Actions workflow `.github/workflows/docs.yml`
  WHEN commits are pushed to `main`
  THEN the workflow installs dependencies, builds the VitePress site, uploads `docs/.vitepress/dist`, and deploys it to GitHub Pages with `contents: read`, `pages: write`, and `id-token: write` permissions.

- GIVEN a pull request targeting `main`
  WHEN `.github/workflows/docs.yml` runs
  THEN the workflow verifies that `npm run docs:build` succeeds without deploying to GitHub Pages.
