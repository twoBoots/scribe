# Design: Core Browser Engine & Package Scaffold (`core-engine`)

## Architecture Overview

`@twoBoots/scribe` is structured as a multi-entrypoint ESM TypeScript library built with `tsdown`. This track implements the foundational `core` layer so future `vue`, `react`, and `svelte` adapters are thin reactive wrappers over `ScribeController.subscribe(...)`.

```mermaid
flowchart LR
    App["Consumer / Future useScribe Adapter"] --> Controller["ScribeController (State Machine & Public API)"]
    Controller --> Loader["AssetLoader (Cache API + Progress + Fallback)"]
    Controller --> Mic["MicCapture (MediaDevices + 16kHz PCM Resampler)"]
    Controller --> Decoder["AudioDecoder (Blob/ArrayBuffer -> 16kHz Float32Array)"]
    Controller --> Runtime["TinyAsrRuntime (Worker Bridge / Injectable Adapter)"]
    Runtime --> Worker["Web Worker (TinyASR WASM + Model Bytes)"]
```

## Package & Tooling Layout

- **Package name**: `@twoBoots/scribe` (`"type": "module"`, `"sideEffects": false`)
- **Exports** (initial):
  - `.` -> `dist/index.js` + `dist/index.d.ts` (re-exports core)
  - `./core` -> `dist/core.js` + `dist/core.d.ts`
- **Build**: `tsdown` generating ESM bundles and `.d.ts` declarations.
- **Test & Coverage**: `vitest` with `@vitest/coverage-v8`, enforcing >80% coverage across statements, branches, functions, and lines.
- **Lint & Format**: Oxc (`oxlint`, `oxfmt`).
- **Tech Stack Note**: Adding `tsdown`, `typescript`, `vitest`, `@vitest/coverage-v8`, `oxlint`, and `oxfmt` as devDependencies will also be reflected in `.cooper/definition/tech-stack.md`.

## Module Breakdown (`src/core/`)

1. **`types.ts`**: Public TypeScript interfaces and discriminated error codes:
   - `ScribeStatus`: `'idle' | 'loading' | 'ready' | 'listening' | 'transcribing' | 'error'`
   - `ScribeErrorCode`: `'UNSUPPORTED_ENVIRONMENT' | 'PERMISSION_DENIED' | 'ASSET_LOAD_FAILED' | 'ENGINE_INIT_FAILED' | 'TRANSCRIPTION_FAILED' | 'INVALID_STATE'`
   - `ScribeError`: `Error` subclass with `code: ScribeErrorCode` and optional `cause: unknown`.
   - `TranscriptSegment`: `{ text: string; startMs?: number; endMs?: number; isFinal: boolean }`
   - `DownloadProgress`: `{ asset: 'wasm' | 'model' | 'vad'; loaded: number; total: number | null; ratio: number | null }`
   - `ScribeState`: `{ status: ScribeStatus; isReady: boolean; isListening: boolean; isLoading: boolean; progress: DownloadProgress | null; partialTranscript: string; transcript: string; segments: TranscriptSegment[]; error: ScribeError | null }`
   - `ScribeOptions`: `{ wasmUrl: string; modelUrl: string; vadUrl?: string; language?: string; cacheName?: string; cache?: boolean; fetcher?: typeof fetch; runtimeFactory?: () => TinyAsrRuntime }`
   - `TinyAsrRuntime`: injectable runtime interface (`init`, `startStream`, `pushAudio`, `stopStream`, `transcribeBuffer`, `dispose`) with typed event callbacks (`onPartial`, `onFinal`, `onError`).
2. **`errors.ts`**: `ScribeError` class and helper factories for deterministic, actionable errors.
3. **`asset-loader.ts`**:
   - Fetches `wasmUrl`, `modelUrl`, and optional `vadUrl`.
   - Uses `globalThis.caches` (Cache API, default cache name `'scribe-tinyasr-v1'`) when `cache !== false` and Cache API is available.
   - If Cache API is unavailable or throws (e.g., restricted context, private browsing, quota exceeded), logs no uncaught exception and transparently falls back to uncached `fetcher` / `fetch`.
   - Streams `Response.body` chunks when readable to emit `DownloadProgress` updates (`loaded`, `total`, `ratio`), falling back cleanly to `response.arrayBuffer()` when `body` is unavailable.
   - Supports `AbortSignal` cancellation.
4. **`audio.ts`**:
   - `resampleTo16kMono(input: Float32Array, sourceSampleRate: number): Float32Array` — pure, deterministic linear resampler to 16,000 Hz mono PCM.
   - `mixToMono(channels: readonly Float32Array[]): Float32Array` — averages multi-channel audio buffers into mono.
   - `decodeAudioTo16kMono(input: Blob | ArrayBuffer | Float32Array, audioContextFactory?): Promise<Float32Array>` — passes `Float32Array` through directly (assumed 16 kHz mono) and decodes `Blob`/`ArrayBuffer` via `AudioContext.decodeAudioData`.
   - `MicCapture` — requests microphone via `navigator.mediaDevices.getUserMedia({ audio: true })`, connects to `AudioContext` (`ScriptProcessorNode` in v0.1, with `AudioWorkletNode` upgrade planned), downsamples to 16 kHz mono chunks, and guarantees all `MediaStreamTrack`s and `AudioContext` are stopped/closed on `stop()` or error.
5. **`worker-runtime.ts`**:
   - Default `TinyAsrRuntime` implementation communicating with a Web Worker over a typed postMessage protocol (`init`, `start`, `push`, `stop`, `transcribe`, `dispose` <-> `ready`, `partial`, `final`, `error`).
   - Supports transferring `Float32Array.buffer` (`Transferable`) to avoid main-thread audio copy overhead.
   - Validates browser Worker availability and surfaces `UNSUPPORTED_ENVIRONMENT` if unavailable (e.g., SSR).
6. **`scribe.ts`**:
   - `createScribe(options: ScribeOptions): ScribeController`
   - Manages state transitions, subscriber notifications (`subscribe(listener)` returning an unsubscribe function), and lifecycle guards:
     - `load(signal?)`: loads assets (cached or fetched), initializes runtime, transitions `idle -> loading -> ready` (or `error`). Idempotent if already `ready`; deduplicates concurrent `load()` calls.
     - `start()`: auto-loads if `idle`, starts microphone capture, streams 16 kHz PCM chunks to runtime, transitions to `listening`.
     - `stop()`: stops microphone capture, flushes runtime stream, transitions back to `ready` with final transcript.
     - `transcribe(audio)`: auto-loads if `idle`, decodes audio to 16 kHz mono PCM, runs full-buffer transcription, updates `transcript` and `segments`, returns `TranscriptionResult`.
     - `reset()`: clears `partialTranscript`, `transcript`, `segments`, and `error` without unloading the model.
     - `destroy()`: stops active capture, aborts pending loads, disposes runtime/worker, clears subscribers.

## Reuse Check

- **`ScribeError` (`src/core/errors.ts`)**:
  1. Codebase: Greenfield repository — no existing error utilities.
  2. Preferred libraries (`tech-stack.md`): Empty — skipped.
  3. Declared dependencies (`package.json`): None yet — zero runtime dependencies desired to keep `@twoBoots/scribe` lightweight.
- **`AssetLoader` (`src/core/asset-loader.ts`)**:
  1. Codebase: Greenfield — no existing loader.
  2. Preferred libraries: Empty — skipped.
  3. Declared dependencies: None — uses standard browser `fetch`, `ReadableStream`, and `Cache` Web APIs directly.
- **`audio.ts` (`resampleTo16kMono`, `mixToMono`, `MicCapture`)**:
  1. Codebase: Greenfield — no existing audio helpers.
  2. Preferred libraries: Empty — skipped.
  3. Declared dependencies: None — uses standard `Web Audio API` and `MediaDevices` directly with a small, pure resampler to avoid heavy DSP dependencies.
- **`WorkerTinyAsrRuntime` (`src/core/worker-runtime.ts`)**:
  1. Codebase: Greenfield — no existing worker bridge.
  2. Preferred libraries: Empty — skipped.
  3. Declared dependencies: None — uses standard `Worker` postMessage API directly.
- **`createScribe` (`src/core/scribe.ts`)**:
  1. Codebase: Greenfield — no existing controller/store.
  2. Preferred libraries: Empty — skipped.
  3. Declared dependencies: None — a minimal pub-sub store (~20 lines) avoids pulling external state managers into a framework-agnostic library.
