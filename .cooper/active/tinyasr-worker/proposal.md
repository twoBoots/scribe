# Proposal: TinyASR Web Worker Runtime (`tinyasr-worker`)

## Problem Statement
`scribe-core` provides the main-thread `createScribe` controller, asset loader, microphone capture pipeline, and `createWorkerTinyAsrRuntime` proxy speaking a typed `WorkerRequestMessage` / `WorkerOutboundMessage` protocol. However, `@twoBoots/scribe` does not yet ship the concrete Web Worker runtime that executes Telegram's TinyASR WebAssembly module (`tinyasr.wasm`), decompresses `*.tzf.gz` model packs, optionally initializes Silero VAD, and responds to the main-thread worker protocol.

Without this concrete worker runtime, consumers must implement their own Web Worker boilerplate, WASM memory marshaling, gzip decompression, and streaming lifecycle orchestration before they can run TinyASR in the browser.

## Proposed Solution
Introduce the `@twoBoots/scribe/worker` entrypoint (`src/worker/`) implementing a self-contained, zero-runtime-dependency browser Web Worker for Telegram's TinyASR:

1. **Gzip Asset Decompression**: Transparently detect and decompress gzipped `*.tzf.gz` model packs (and optional gzipped VAD packs) using the browser's `DecompressionStream('gzip')`, passing uncompressed `ArrayBuffer` payloads through directly and reporting clear errors when decompression is unsupported or payloads are corrupt.
2. **WASM Engine Binding**: Instantiate `tinyasr.wasm`, validate required WASM exports, manage linear-memory heap allocations safely in `try/finally` blocks, initialize the model (and optional Silero VAD and language configuration), feed streaming 16 kHz mono Float32 PCM chunks, run full-buffer transcription, and deterministically release WASM resources on disposal.
3. **Typed Worker Message Handler**: Export a testable `createTinyAsrWorkerHandler` factory speaking the exact `WorkerRequestMessage` / `WorkerOutboundMessage` protocol from `src/core/worker-runtime.ts`, enabling >80% unit test coverage in Node/Vitest without real binary WASM weights.
4. **Worker Entrypoint & Package Export**: Export `./worker` in `package.json` and `tsdown.config.ts` with a safe global scope guard so the module auto-attaches when loaded as a dedicated Web Worker while remaining safely importable in Node/Vitest and SSR environments.

## User Benefit
- Consumers can instantiate Scribe with the bundled `@twoBoots/scribe/worker` entrypoint out of the box—no custom WASM glue code or worker boilerplate required.
- Heavy model decompression and ASR inference stay completely off the UI thread.
- Deterministic `dispose` cleanup prevents WASM linear-memory leaks across repeated mount/unmount cycles.

## Scope Boundaries

### In Scope
- `src/worker/gzip.ts`: Gzip detection and `DecompressionStream('gzip')` decompression helper with clear fallback/error reporting.
- `src/worker/wasm-engine.ts`: `TinyAsrEngine` interface and concrete `createWasmTinyAsrEngine` WASM binding with optional Silero VAD support and safe linear-memory lifecycle management.
- `src/worker/handler.ts`: `createTinyAsrWorkerHandler` implementing the full `WorkerRequestMessage` / `WorkerOutboundMessage` protocol with serialized request execution, streaming PCM buffering, partial/final transcript emission, error correlation, and idempotent disposal.
- `src/worker/index.ts`: `attachTinyAsrWorker` helper, guarded dedicated-worker auto-registration, and public worker exports.
- `tsdown.config.ts` and `package.json`: Add the `./worker` build entry and package export.
- Unit tests (`src/worker/*.test.ts`) achieving >80% coverage across statements, branches, functions, and lines in Vitest.

### Out of Scope
- Bundling or distributing `tinyasr.wasm`, `*.tzf.gz`, or Silero VAD binary assets inside the npm package.
- Breaking changes to `WorkerRequestMessage`, `WorkerOutboundMessage`, or `createWorkerTinyAsrRuntime` in `src/core/worker-runtime.ts`.
- Framework adapters (`vue`, `react`, `svelte`).
- WebGPU inference backends (WASM CPU execution is the target for this track; the `TinyAsrEngine` abstraction keeps future backends decoupled).
