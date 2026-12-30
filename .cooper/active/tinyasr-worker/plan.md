# Implementation Plan: TinyASR Web Worker Runtime (`tinyasr-worker`)

## Phase 1: Gzip Decompression & WASM Engine Binding

- [x] Task: Gzip Detection & Decompression Helper (`src/worker/gzip.ts`) (5e2f259)
  - [x] Sub-task: Write unit tests for `isGzipBuffer` and `maybeDecompressGzip` covering gzip round-trip, uncompressed pass-through, missing `DecompressionStream`, custom decompressor, and corrupt payloads (`src/worker/gzip.test.ts`) (Red)
  - [x] Sub-task: Implement `isGzipBuffer` and `maybeDecompressGzip` in `src/worker/gzip.ts` (Green)
  - [x] Sub-task: Refactor, run `npm run lint` and `npm run typecheck`, and verify >80% coverage (Refactor)

- [x] Task: TinyASR WASM Engine Adapter (`src/worker/wasm-engine.ts`) (e1d6209)
  - [x] Sub-task: Write unit tests for `createWasmTinyAsrEngine` using a mock `WebAssembly.Memory` and export table covering instantiation, export validation, linear-memory alloc/free discipline, optional Silero VAD init/failure, streaming `startStream`/`pushAudio`/`stopStream`, JSON & plain-text result normalization, `transcribeBuffer` (direct + fallback), and idempotent `dispose` (`src/worker/wasm-engine.test.ts`) (Red)
  - [x] Sub-task: Implement `TinyAsrEngine`, `TinyAsrWasmExports`, and `createWasmTinyAsrEngine` in `src/worker/wasm-engine.ts` (Green)
  - [x] Sub-task: Refactor memory marshaling helpers, run `npm run lint` and `npm run typecheck`, and verify >80% coverage (Refactor)

- [x] Task: Phase 1 Verification & Checkpoint [checkpoint: 02baf18]
  - [x] Sub-task: Run `git fetch origin main` and check for `.cooper/definition/workflow.md` or `.cooper/specs/` updates
  - [x] Sub-task: Run `CI=true npm run typecheck && CI=true npm run lint && CI=true npm run test:coverage`
  - [x] Sub-task: Create Phase 1 checkpoint commit with Git Notes summary and push to `origin tinyasr-worker`

## Phase 2: Worker Message Handler & Protocol Orchestration

- [x] Task: Typed Worker Message Handler Factory (`src/worker/handler.ts`) (26b2fcf)
  - [x] Sub-task: Write unit tests for `createTinyAsrWorkerHandler` covering `init` (with gzipped model & optional VAD, re-init cleanup, init failure), `start`, `push` (chunk forwarding, empty chunk skip, partial deduplication), `stop`, `transcribe`, `dispose` (idempotency & post-dispose rejection), serialized async ordering, and error `id` correlation (`src/worker/handler.test.ts`) (Red)
  - [x] Sub-task: Implement `createTinyAsrWorkerHandler` in `src/worker/handler.ts` adhering strictly to `WorkerRequestMessage` and `WorkerOutboundMessage` from `src/core/worker-runtime.ts` (Green)
  - [x] Sub-task: Refactor handler state transitions and queue logic, run `npm run lint` and `npm run typecheck`, and verify >80% coverage (Refactor)

- [x] Task: Main-Thread Proxy & Worker Handler Protocol Integration Tests (`src/worker/handler.test.ts`) (26b2fcf)
  - [x] Sub-task: Write integration tests bridging `createWorkerTinyAsrRuntime` (`src/core/worker-runtime.ts`) to `createTinyAsrWorkerHandler` via an in-memory mock `Worker` covering full `init -> startStream -> pushAudio -> stopStream`, `transcribeBuffer`, error propagation, and `dispose` (Red)
  - [x] Sub-task: Fix any protocol edge cases uncovered by integration tests (Green)
  - [x] Sub-task: Refactor test helpers and verify >80% coverage across `src/worker/` (Refactor)

- [x] Task: Phase 2 Verification & Checkpoint [checkpoint: 19bf79b]
  - [x] Sub-task: Run `git fetch origin main` and check for `.cooper/definition/workflow.md` or `.cooper/specs/` updates
  - [x] Sub-task: Run `CI=true npm run typecheck && CI=true npm run lint && CI=true npm run test:coverage`
  - [x] Sub-task: Create Phase 2 checkpoint commit with Git Notes summary and push to `origin tinyasr-worker`

## Phase 3: Worker Entrypoint, Package Exports & Build Verification

- [x] Task: Worker Entrypoint & Guarded Auto-Registration (`src/worker/index.ts`) (357f547)
  - [x] Sub-task: Write unit tests for `attachTinyAsrWorker` and non-worker environment import safety (`src/worker/index.test.ts`) (Red)
  - [x] Sub-task: Implement `attachTinyAsrWorker`, dedicated-worker global guard, and public exports in `src/worker/index.ts` (Green)
  - [x] Sub-task: Refactor and verify >80% coverage (Refactor)

- [x] Task: Multi-Entry Build & Package Export Configuration (`tsdown.config.ts`, `package.json`) (357f547)
  - [x] Sub-task: Add `'worker/index': 'src/worker/index.ts'` to `tsdown.config.ts` and `"./worker"` export (plus `sideEffects` entry for `./dist/worker/index.mjs`) to `package.json`
  - [x] Sub-task: Run `npm run build` and verify `dist/worker/index.mjs` and `dist/worker/index.d.mts` emit cleanly without errors or broken type references

- [x] Task: Phase 3 Verification & Checkpoint [checkpoint: fb5ba9b]
  - [x] Sub-task: Run `git fetch origin main` and check for `.cooper/definition/workflow.md` or `.cooper/specs/` updates
  - [x] Sub-task: Run full quality suite: `CI=true npm run typecheck && CI=true npm run lint && CI=true npm run format:check && CI=true npm run test:coverage && CI=true npm run build`
  - [x] Sub-task: Create Phase 3 checkpoint commit with Git Notes summary and push to `origin tinyasr-worker`
