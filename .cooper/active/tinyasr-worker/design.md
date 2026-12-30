# Design: TinyASR Web Worker Runtime (`tinyasr-worker`)

## Architecture Overview
`@twoBoots/scribe/worker` implements the worker-side counterpart to `createWorkerTinyAsrRuntime` (`src/core/worker-runtime.ts`). The implementation is split into four focused modules under `src/worker/` so each layer can be tested deterministically in Node/Vitest while compiling cleanly into a standalone browser Web Worker ESM bundle via `tsdown`.

```
Main Thread (src/core/worker-runtime.ts)
   │  postMessage(WorkerRequestMessage)
   ▼
src/worker/index.ts  (guarded self.onmessage auto-attach + attachTinyAsrWorker)
   │
   ▼
src/worker/handler.ts (createTinyAsrWorkerHandler — protocol state machine & queue)
   ├── src/worker/gzip.ts        (gzip magic detection + DecompressionStream('gzip'))
   └── src/worker/wasm-engine.ts (TinyAsrEngine + WebAssembly instantiation & memory ABI)
```

## Reuse Check
Evaluated in order per `.cooper/definition/workflow.md` (Reuse Before Building): (1) existing codebase, (2) preferred libraries in `.cooper/definition/tech-stack.md` (currently empty — skipped), (3) declared runtime dependencies in `package.json` (currently none; `devDependencies` are build, test, and lint tooling only).

| Component / Helper | (1) Codebase | (2) Preferred Libraries | (3) Declared Dependencies | Decision |
| --- | --- | --- | --- | --- |
| Protocol & result types (`WorkerRequestMessage`, `WorkerOutboundMessage`, `TranscriptionResult`, `TranscriptSegment`, `TinyAsrRuntimeInitParams`) | Already defined in `src/core/worker-runtime.ts` and `src/core/types.ts`. | Skipped (empty). | N/A | **Reuse directly** via type-only imports from `../core/worker-runtime.js` and `../core/types.js`. |
| Gzip detection & decompression (`isGzipBuffer`, `maybeDecompressGzip` in `src/worker/gzip.ts`) | `src/core/asset-loader.ts` intentionally returns raw `ArrayBuffer` bytes and contains no decompression helper. | Skipped (empty). | No runtime decompression library declared in `package.json`. | **Build thin native helper** wrapping standard `DecompressionStream('gzip')` with an injectable `decompressor` option for tests and a clear error when unavailable. |
| WASM instantiation & linear-memory bridge (`createWasmTinyAsrEngine` in `src/worker/wasm-engine.ts`) | `src/core/worker-runtime.ts` only implements the main-thread `Worker` proxy; no WASM loader or memory marshaler exists. | Skipped (empty). | No runtime WASM helper declared in `package.json`. | **Build focused WASM engine adapter** using native `WebAssembly.instantiate` and `TextDecoder`/`TextEncoder` with an injectable `instantiate` hook for tests. |
| Worker protocol handler & scope attachment (`createTinyAsrWorkerHandler`, `attachTinyAsrWorker` in `src/worker/handler.ts` & `src/worker/index.ts`) | `src/core/worker-runtime.ts` implements the caller side of the protocol, not the worker-side receiver/dispatcher. | Skipped (empty). | No runtime worker RPC library declared in `package.json`. | **Build lightweight handler factory** tailored to the exact 6-message `WorkerRequestMessage` union without adding external dependencies. |

## Component Breakdown

### 1. Gzip Decompression (`src/worker/gzip.ts`)
- **`isGzipBuffer(buffer: ArrayBuffer): boolean`**: Returns `true` when `buffer.byteLength >= 2` and the first two bytes match the gzip magic header (`0x1f`, `0x8b`).
- **`maybeDecompressGzip(buffer: ArrayBuffer, options?: GzipDecompressOptions): Promise<ArrayBuffer>`**:
  - If `!isGzipBuffer(buffer)`, returns `buffer` unchanged (supports already-decompressed `.tzf` model packs or HTTP servers that transparently decompress `Content-Encoding: gzip`).
  - If `options?.decompressor` is provided, delegates to it (used for deterministic testing or custom polyfills).
  - Otherwise checks `typeof globalThis.DecompressionStream === "function"`. If unavailable, throws a descriptive `Error` explaining that `DecompressionStream('gzip')` is unsupported in this runtime and pre-decompressed model packs or a custom decompressor are required.
  - Pipes `buffer` through `new DecompressionStream("gzip")` (using `Response` or `ReadableStream` chunk collection), concatenates output chunks into a single `ArrayBuffer`, and wraps stream/corrupt-archive failures with a clear error message.

### 2. WASM Engine Abstraction & Binding (`src/worker/wasm-engine.ts`)
Defines a clean engine interface so the worker handler is decoupled from raw WASM pointer management:

```ts
export interface TinyAsrEngineInitParams {
  wasm: ArrayBuffer;
  model: ArrayBuffer;
  vad?: ArrayBuffer;
  language?: string;
}

export interface TinyAsrEngine {
  init(params: TinyAsrEngineInitParams): Promise<void>;
  startStream(): Promise<void> | void;
  pushAudio(chunk: Float32Array): Promise<string | null> | string | null;
  stopStream(): Promise<TranscriptionResult> | TranscriptionResult;
  transcribeBuffer(pcm16k: Float32Array): Promise<TranscriptionResult> | TranscriptionResult;
  dispose(): Promise<void> | void;
}
```

`TinyAsrWasmExports` models the expected TinyASR WASM C-ABI surface:
- `memory: WebAssembly.Memory`
- `alloc(byteLength: number): number` (or `malloc` fallback)
- `free(ptr: number): void`
- `tinyasr_init(modelPtr: number, modelLen: number, langPtr: number, langLen: number): number` (returns engine handle `> 0`, or `<= 0` on error)
- `tinyasr_init_vad?(handle: number, vadPtr: number, vadLen: number): number` (optional Silero VAD initializer; non-zero return indicates failure)
- `tinyasr_reset(handle: number): number` (starts/resets streaming session)
- `tinyasr_feed(handle: number, pcmPtr: number, sampleCount: number): number` (ingests 16 kHz mono Float32 PCM samples)
- `tinyasr_get_partial?(handle: number): number` (returns pointer to null-terminated UTF-8 partial string, or `0`)
- `tinyasr_finalize(handle: number): number` (flushes stream and returns pointer to null-terminated UTF-8 string or JSON `TranscriptionResult`)
- `tinyasr_transcribe?(handle: number, pcmPtr: number, sampleCount: number): number` (one-shot full-buffer transcription; if absent, falls back to `reset` -> `feed` -> `finalize`)
- `tinyasr_free_string?(ptr: number): void` (frees engine-allocated result strings; falls back to `free` if omitted)
- `tinyasr_dispose(handle: number): void` (destroys engine instance and frees internal model/VAD memory)

Key implementation guarantees in `createWasmTinyAsrEngine(options?)`:
- **Injectable Instantiation**: Accepts `instantiate?: (wasm: ArrayBuffer, imports: WebAssembly.Imports) => Promise<WebAssembly.WebAssemblyInstantiatedSource | WebAssembly.Instance>` defaulting to `WebAssembly.instantiate`, plus optional custom `imports`.
- **Export Validation**: Validates presence of required exports (`memory`, `alloc`/`malloc`, `free`, `tinyasr_init`, `tinyasr_reset`, `tinyasr_feed`, `tinyasr_finalize`, `tinyasr_dispose`) and throws a clear error listing missing exports before attempting initialization.
- **Memory Safety**: Every temporary buffer copied into WASM linear memory (model bytes, VAD bytes, UTF-8 language string, Float32 PCM chunks) is freed in a `finally` block. Result string pointers read via `TextDecoder` are freed in a `finally` block.
- **Result Normalization**: Parses returned UTF-8 payload as JSON `{ transcript, segments }` when valid JSON with string `transcript`, or wraps plain text as `{ transcript: trimmed, segments: trimmed ? [{ text: trimmed, isFinal: true }] : [] }`.
- **Deterministic Cleanup**: `dispose()` calls `tinyasr_dispose(handle)` once, zeroes out internal `handle` and `exports` references, and is safe to call multiple times.

### 3. Worker Message Handler (`src/worker/handler.ts`)
Exports `createTinyAsrWorkerHandler(options: TinyAsrWorkerHandlerOptions): TinyAsrWorkerHandler`:

```ts
export interface TinyAsrWorkerHandlerOptions {
  postMessage: (message: WorkerOutboundMessage) => void;
  engineFactory?: () => TinyAsrEngine;
  decompress?: (buffer: ArrayBuffer) => Promise<ArrayBuffer>;
}

export interface TinyAsrWorkerHandler {
  handleMessage(message: WorkerRequestMessage): Promise<void>;
  dispose(): Promise<void>;
}
```

Protocol behavior (matching `src/core/worker-runtime.ts` exactly):
- **Serialized Execution**: Async lifecycle messages (`init`, `start`, `push`, `stop`, `transcribe`, `dispose`) are chained through an internal promise queue so a `stop` or `transcribe` never races ahead of an in-flight `init` or `push`.
- **`init`**:
  - Rejects with `{ type: "error", id, message }` if the handler has been disposed.
  - If already initialized, disposes the previous engine instance before re-initializing.
  - Decompresses `message.model` (and `message.vad` if provided) via `decompress` (default `maybeDecompressGzip`).
  - Creates engine via `engineFactory` (default `createWasmTinyAsrEngine`) and calls `engine.init({ wasm, model, vad, language })`.
  - On success: marks initialized and posts `{ type: "ready", id }`.
  - On failure: disposes partial engine instance, keeps handler uninitialized, and posts `{ type: "error", id, message }`.
- **`start`**:
  - Verifies initialized and not disposed (otherwise posts `{ type: "error", id, message }`).
  - Resets streaming state (`isStreaming = true`, `lastPartial = ""`, clears pending chunk buffer), calls `engine.startStream()`, and posts `{ type: "ack", id }`.
- **`push`**:
  - If disposed, ignores silently (fire-and-forget).
  - If not initialized or not streaming, posts `{ type: "error", message }`.
  - Skips empty chunks (`chunk.length === 0`).
  - Passes `chunk` to `engine.pushAudio(chunk)`. If a non-empty partial transcript string is returned and differs from `lastPartial`, updates `lastPartial` and posts `{ type: "partial", text }`.
- **`stop`**:
  - Verifies initialized, not disposed, and active stream (otherwise posts `{ type: "error", id, message }`).
  - Sets `isStreaming = false`, clears `lastPartial`, awaits `engine.stopStream()`, and posts `{ type: "final", id, result }`.
- **`transcribe`**:
  - Verifies initialized and not disposed (otherwise posts `{ type: "error", id, message }`).
  - Awaits `engine.transcribeBuffer(message.pcm16k)` and posts `{ type: "final", id, result }`.
- **`dispose`**:
  - Idempotent: marks disposed, resets streaming state, calls `engine.dispose()` if present, and clears engine reference. Does not post an error on repeated `dispose` calls.

### 4. Worker Entrypoint & Package Configuration (`src/worker/index.ts`, `tsdown.config.ts`, `package.json`)
- **`attachTinyAsrWorker(scope, options)`**: Binds `scope.onmessage` to `handler.handleMessage(event.data)` using `scope.postMessage.bind(scope)` and returns a cleanup function that detaches `scope.onmessage` and calls `handler.dispose()`.
- **Environment-Safe Auto-Registration**: `isDedicatedWorkerGlobal()` checks whether code is executing inside a dedicated Web Worker (`typeof self !== "undefined" && typeof self.postMessage === "function" && typeof window === "undefined"` and `typeof WorkerGlobalScope !== "undefined"` when present). Only then does `src/worker/index.ts` auto-call `attachTinyAsrWorker(self)`. Importing `@twoBoots/scribe/worker` in Node/Vitest or SSR will not throw or mutate global state.
- **Build & Package Exports**:
  - `tsdown.config.ts`: add `'worker/index': 'src/worker/index.ts'` to `entry`.
  - `package.json`:
    - Add `"./worker": { "types": "./dist/worker/index.d.mts", "import": "./dist/worker/index.mjs" }` to `exports`.
    - Update `"sideEffects": ["./dist/worker/index.mjs"]` so bundlers preserve the worker entrypoint's self-registration while keeping `@twoBoots/scribe` and `@twoBoots/scribe/core` fully tree-shakeable.

## Testing Strategy
- All tests run in Vitest (`environment: 'node'`) with `npm run test:coverage` enforcing >80% coverage across statements, branches, functions, and lines.
- `src/worker/gzip.test.ts`: Tests gzip magic detection, uncompressed pass-through, `DecompressionStream('gzip')` round-trip (using Node's `CompressionStream('gzip')`), missing `DecompressionStream` error, custom decompressor injection, and corrupt gzip error handling.
- `src/worker/wasm-engine.test.ts`: Tests WASM instantiation with a synthetic `WebAssembly.Memory` + mock export table verifying linear-memory copy/free discipline, missing export validation, optional Silero VAD init & failure, streaming `startStream`/`pushAudio`/`stopStream`, JSON and plain-text result parsing, `transcribeBuffer` (direct export and fallback path), and idempotent `dispose`.
- `src/worker/handler.test.ts`: Tests every `WorkerRequestMessage` type, request `id` correlation, partial transcript deduplication, out-of-order/serialized message execution, error handling for uninitialized/disposed/non-streaming states, re-initialization cleanup, and end-to-end compatibility with `createWorkerTinyAsrRuntime` via an in-memory mock `Worker` bridge.
- `src/worker/index.test.ts`: Tests `attachTinyAsrWorker` wiring/detachment and verifies safe import in Node without Web Worker globals.
