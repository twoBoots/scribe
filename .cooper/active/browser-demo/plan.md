# Implementation Plan: Browser Demo Playground (`browser-demo`)

## Phase 1: Config, Copy, Cache Detection & Offline Mock Harness
- [x] Task: Demo Configuration & URL Validation (`demo/src/config.ts`) (523afd7)
  - [x] Sub-task: Write failing unit tests for default Telegram TinyASR URLs, mode toggling, and URL validation in `demo/src/config.test.ts` (Red)
  - [x] Sub-task: Implement `demo/src/config.ts` with strict types and validation helpers (Green)
  - [x] Sub-task: Refactor and verify >80% coverage (Refactor)
- [x] Task: Status Labels & Error Copy Formatting (`demo/src/messages.ts`) (b566000)
  - [x] Sub-task: Write failing unit tests in `demo/src/messages.test.ts` covering all `ScribeErrorCode` variants, status labels, Australian English `-ise` conventions, and zero em-dashes (Red)
  - [x] Sub-task: Implement `demo/src/messages.ts` in `speak-like-me` voice (Green)
  - [x] Sub-task: Refactor and verify >80% coverage (Refactor)
- [x] Task: Cache API Hit/Miss Probe & Tracked Fetcher (`demo/src/cache-status.ts`) (b6d4e06)
  - [x] Sub-task: Write failing unit tests in `demo/src/cache-status.test.ts` for cache hit, cache miss, cache unavailable, and cache clear flows (Red)
  - [x] Sub-task: Implement `demo/src/cache-status.ts` reusing `DEFAULT_CACHE_NAME` from `src/core/index.ts` (Green)
  - [x] Sub-task: Refactor and verify >80% coverage (Refactor)
- [x] Task: Offline Mock Runtime & Mic Capture (`demo/src/mock-runtime.ts`) (0228422)
  - [x] Sub-task: Write failing unit tests in `demo/src/mock-runtime.test.ts` for simulated chunked download progress, partial/final mic streaming, audio file transcription, and fault injection (Red)
  - [x] Sub-task: Implement `demo/src/mock-runtime.ts` implementing `TinyAsrRuntime` and `MicCaptureController` (Green)
  - [x] Sub-task: Refactor and verify >80% coverage (Refactor)
- [x] Task: Phase 1 Verification & Checkpoint [checkpoint: 2dc796b]
  - [x] Sub-task: Sync workflow and specs (`git fetch origin main`)
  - [x] Sub-task: Run `CI=true npm test`, `npm run typecheck`, and `npm run lint`
  - [x] Sub-task: Create Phase 1 checkpoint commit, attach Git Note, and push (`git push origin browser-demo`)

## Phase 2: Playground Controller & DOM View
- [x] Task: Playground State Controller (`demo/src/controller.ts`) (04d5b86)
  - [x] Sub-task: Write failing unit tests in `demo/src/controller.test.ts` covering load + progress/cache state, live recording toggle, file upload transcription, config updates with clean `destroy()`, reset, clear cache, and error banners (Red)
  - [x] Sub-task: Implement `demo/src/controller.ts` wrapping `createScribe` (Green)
  - [x] Sub-task: Refactor and verify >80% coverage (Refactor)
- [x] Task: Thin DOM View & Static Shell (`demo/src/view.ts`, `demo/src/main.ts`, `demo/index.html`, `demo/styles.css`) (193ac7b)
  - [x] Sub-task: Write failing unit tests in `demo/src/view.test.ts` verifying DOM rendering of progress bar, cache hit/miss badge, recording toggle state, partial/final transcripts, file upload binding, reset/clear buttons, and error banners via a lightweight DOM harness (Red)
  - [x] Sub-task: Implement `demo/src/view.ts`, `demo/src/main.ts`, `demo/index.html`, and `demo/styles.css` with relative asset paths and `speak-like-me` UI copy (Green)
  - [x] Sub-task: Refactor and verify >80% coverage (Refactor)
- [x] Task: Phase 2 Verification & Checkpoint [checkpoint: bcd88d6]
  - [x] Sub-task: Sync workflow and specs (`git fetch origin main`)
  - [x] Sub-task: Run `CI=true npm test`, `npm run typecheck`, and `npm run lint`
  - [x] Sub-task: Create Phase 2 checkpoint commit, attach Git Note, and push (`git push origin browser-demo`)

## Phase 3: Static Build Pipeline & Documentation
- [x] Task: Static Bundle Build & Tooling Integration (727dd38)
  - [x] Sub-task: Write failing verification test or build check asserting `demo/dist/` emits `index.html`, `styles.css`, and compiled JS with relative asset paths (Red)
  - [x] Sub-task: Add `build:demo` script (using `tsdown` + static asset copy) and include `demo/src` in `tsconfig.json`, `vitest.config.ts`, `oxlint`, and `oxfmt` scripts (Green)
  - [x] Sub-task: Refactor build config, run full coverage check (`npm run test:coverage`), and verify `demo/dist/` is gitignored cleanly (Refactor)
- [x] Task: Playground Documentation (`demo/README.md`) (831728c)
  - [x] Sub-task: Write `demo/README.md` covering local preview, live vs. offline mock mode, configuring TinyASR URLs, and embedding `demo/dist/` inside the GitHub Pages VitePress docs site (strictly in `speak-like-me` voice)
  - [x] Sub-task: Verify links, zero em-dashes, and Australian English spelling
- [x] Task: Phase 3 Verification & Checkpoint [checkpoint: e5c9df2]
  - [x] Sub-task: Sync workflow and specs (`git fetch origin main`)
  - [x] Sub-task: Run `CI=true npm run test:coverage && npm run typecheck && npm run lint && npm run format:check && npm run build && npm run build:demo`
  - [x] Sub-task: Create Phase 3 checkpoint commit, attach Git Note, and push (`git push origin browser-demo`)
