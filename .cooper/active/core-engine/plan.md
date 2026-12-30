# Implementation Plan: Core Browser Engine & Package Scaffold (`core-engine`)

## Phase 1: Package & Tooling Scaffold

- [x] Task: Update Tech Stack & Initialize `@twoBoots/scribe` Package Scaffold (6e1a389)
  - [x] Sub-task: Document `tsdown` bundler and dev tooling in `.cooper/definition/tech-stack.md`
  - [x] Sub-task: Create `package.json`, `tsconfig.json`, `tsdown.config.ts`, and `vitest.config.ts` (enforcing >80% coverage thresholds)
  - [x] Sub-task: Configure Oxc (`oxlint`, `oxfmt`) scripts, `.gitignore` (`node_modules/`, `dist/`, `coverage/`), and `.github/workflows/ci.yml`
  - [x] Sub-task: Install devDependencies (`npm install`) and verify `CI=true npm test`, `npm run lint`, and `npm run build` run cleanly on a baseline entrypoint
- [x] Task: Phase 1 Verification & Checkpoint [checkpoint: d8d691a]

## Phase 2: Errors, Asset Loader & Audio Pipeline

- [x] Task: Core Types & `ScribeError` (`src/core/types.ts`, `src/core/errors.ts`) (af5231b)
  - [x] Sub-task: Write unit tests for `ScribeError` codes, messages, and cause preservation (Red)
  - [x] Sub-task: Implement `types.ts` and `errors.ts` (Green)
  - [x] Sub-task: Refactor & verify strict types and coverage >80% (Refactor)
- [x] Task: Cache API Asset Loader with Progress & Fallback (`src/core/asset-loader.ts`) (a29b237)
  - [x] Sub-task: Write unit tests for Cache API hit/miss, streaming progress updates, Cache API fallback to uncached `fetch`, HTTP/network failure (`ASSET_LOAD_FAILED`), and `AbortSignal` cancellation (Red)
  - [x] Sub-task: Implement `loadAsset` and `loadScribeAssets` (Green)
  - [x] Sub-task: Refactor & verify coverage >80% (Refactor)
- [x] Task: 16 kHz Mono PCM Resampler, Audio Decoder & Mic Capture (`src/core/audio.ts`) (1d11d90)
  - [x] Sub-task: Write unit tests for `mixToMono`, `resampleTo16kMono`, `decodeAudioTo16kMono` (`Blob`, `ArrayBuffer`, `Float32Array`), and `MicCapture` lifecycle/permission denial/cleanup (Red)
  - [x] Sub-task: Implement `mixToMono`, `resampleTo16kMono`, `decodeAudioTo16kMono`, and `MicCapture` (Green)
  - [x] Sub-task: Refactor & verify coverage >80% (Refactor)
- [x] Task: Phase 2 Verification & Checkpoint [checkpoint: c3c1e8e]

## Phase 3: Worker Runtime Bridge, Scribe Controller & Public Exports

- [x] Task: Web Worker Runtime Bridge (`src/core/worker-runtime.ts`) (aff2f95)
  - [x] Sub-task: Write unit tests for typed postMessage protocol (`init`, `start`, `push`, `stop`, `transcribe`, `dispose`), transferable buffers, partial/final/error events, and `UNSUPPORTED_ENVIRONMENT` in non-browser contexts (Red)
  - [x] Sub-task: Implement `WorkerTinyAsrRuntime` (Green)
  - [x] Sub-task: Refactor & verify coverage >80% (Refactor)
- [x] Task: `createScribe` Controller & Public Entrypoints (`src/core/scribe.ts`, `src/core/index.ts`, `src/index.ts`) (d05b6ac)
  - [x] Sub-task: Write unit tests covering `load()` idempotency & concurrency deduplication, `start()`/`stop()` streaming & auto-load, `transcribe()` buffer/file flow, `subscribe()` notifications, `reset()`, and `destroy()` guards (Red)
  - [x] Sub-task: Implement `createScribe` and wire multi-entry exports (`src/core/index.ts`, `src/index.ts`) (Green)
  - [x] Sub-task: Refactor, verify full build (`npm run build`), `oxlint`, `oxfmt`, and >80% coverage across all modules (Refactor)
- [x] Task: Phase 3 Verification & Checkpoint [checkpoint: b7c15e1]
