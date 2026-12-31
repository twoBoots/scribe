# Design: TinyASR Context Biasing & Live Context Updates (`context-biasing`)

## Data Models & Public API (`src/core/types.ts`)

```ts
export interface ScribeContext {
  title?: string;
  description?: string;
  caption?: string;
  score?: number;
}

export interface ScribeStartOptions {
  context?: ScribeContext | null;
}

export interface ScribeTranscribeOptions {
  context?: ScribeContext | null;
}
```

- `ScribeOptions`: adds `context?: ScribeContext`.
- `TinyAsrRuntime`:
  - `startStream(context?: ScribeContext | null): Promise<void>;`
  - `setContext?(context: ScribeContext | null): Promise<void>;`
  - `transcribeBuffer(pcm16k: Float32Array, context?: ScribeContext | null): Promise<TranscriptionResult>;`
- `ScribeController`:
  - `start(options?: ScribeStartOptions): Promise<void>;`
  - `transcribe(audio: ScribeAudioInput, options?: ScribeTranscribeOptions): Promise<TranscriptionResult>;`
  - `setContext(context: ScribeContext | null): Promise<void>;`

## Architecture & Control Flow

### 1. WASM Engine (`src/worker/wasm-engine.ts`)
- Extend `OfficialTinyAsrWasmExports` with optional exports:
  - `tinyasr_session_set_context?: (sessionPtr: number, titlePtr: number, descPtr: number, captionPtr: number, score: number) => void;`
  - `tinyasr_file_set_context?: (filePtr: number, titlePtr: number, descPtr: number, captionPtr: number, score: number) => void;`
- Keep both optional in `validateOfficialExports` so mocks or older WASM builds without them still load cleanly.
- Add a helper `applyOfficialContext(ex, applyFn, targetPtr, context)`:
  - When `context` is `null`, calls `applyFn(targetPtr, 0, 0, 0, 0)` to clear biasing.
  - Otherwise encodes non-empty `title`, `description`, and `caption` strings as NUL-terminated UTF-8 bytes in WASM memory via `putOfficialBytes`, passes `0` for empty/omitted slots, and passes `score` (`typeof context.score === "number" && Number.isFinite(context.score) ? context.score : 0`, where TinyASR treats `<= 0` as the default `1.5`).
  - Always frees allocated C-string buffers in `finally`.
- `startStream(context?)`: after `tinyasr_session_new`, if `context` is provided (non-null), invoke `tinyasr_session_set_context`.
- `setContext(context)`: if `officialSessionPtr > 0`, invoke `tinyasr_session_set_context` (including clearing with `null`). No-op if the WASM binary does not export `tinyasr_session_set_context`.
- `transcribeBuffer(pcm16k, context?)`: after `tinyasr_file_new`, if `context` is provided (non-null), invoke `tinyasr_file_set_context`.

### 2. Worker Protocol (`src/core/worker-runtime.ts` & `src/worker/handler.ts`)
- Extend `WorkerRequestMessage`:
  - `{ type: "start"; id: number; context?: ScribeContext | null }`
  - `{ type: "setContext"; id: number; context: ScribeContext | null }`
  - `{ type: "transcribe"; id: number; pcm16k: Float32Array; context?: ScribeContext | null }`
- In `handler.ts`:
  - `start` forwards `message.context` to `engine.startStream(message.context)`.
  - `setContext` requires an initialized worker, calls `engine.setContext?.(message.context)` when a streaming session is active, and posts `{ type: "ack", id: message.id }`.
  - `transcribe` forwards `message.context` to `engine.transcribeBuffer(message.pcm16k, message.context)`.

### 3. Core Controller (`src/core/scribe.ts`)
- Maintain `activeContext: ScribeContext | null = options.context ?? null`.
- `setContext(context: ScribeContext | null): Promise<void>`:
  - Rejects with `INVALID_STATE` if destroyed.
  - Updates `activeContext = context`.
  - If `state.status === "listening"` and `runtime?.setContext` exists, awaits `runtime.setContext(activeContext)`.
- `start(startOptions?)`:
  - Resolves `effectiveContext = startOptions && "context" in startOptions ? (startOptions.context ?? null) : activeContext`.
  - Passes `effectiveContext` to `activeRuntime.startStream(effectiveContext)`.
- `transcribe(audio, transcribeOptions?)`:
  - Resolves `effectiveContext = transcribeOptions && "context" in transcribeOptions ? (transcribeOptions.context ?? null) : activeContext`.
  - Passes `effectiveContext` to `activeRuntime.transcribeBuffer(pcm16k, effectiveContext)`.

### 4. Framework Adapters (`src/vue/`, `src/react/`, `src/svelte/`)
- Forward `setContext(context)` (referentially stable in React via `useCallback`, bound method in Vue and Svelte), update `start` and `transcribe` signatures to accept optional options, and re-export `ScribeContext`, `ScribeStartOptions`, `ScribeTranscribeOptions`.

### 5. Documentation & Demos (`docs/`, `demo/`)
- Create `docs/guide/context-biasing.md` written in twoBoots' `/speak-like-me` voice (direct, Australian English `-ise`, zero em-dashes, zero kill-list phrases) and add it to `docs/.vitepress/config.ts` sidebar.
- Update `docs/api/core.md` with the new types and method signatures.
- Add `demo/src/context-biasing.ts` exporting pure form-normalisation and status-formatting helpers, reused by both `demo/` and `docs/components/ScribeDemo.vue` to render a collapsible Context Biasing panel (`Title / brands`, `Description / glossary`, `Caption`, `Score`, `Apply`, `Clear`).

## Reuse check
- **`demo/src/context-biasing.ts`** (pure form-to-`ScribeContext` normaliser and active-bias summary formatter shared between `demo/` and `docs/components/ScribeDemo.vue`):
  1. **Codebase:** Existing demo helpers (`demo/src/asset-indicators.ts`, `demo/src/transcript-history.ts`) follow this exact shared-pure-helper pattern across `demo/` and `docs/components/ScribeDemo.vue`, and neither covers context biasing form normalisation.
  2. **Preferred libraries (`tech-stack.md`):** No form-state or schema library is listed in `tech-stack.md`; keeping `demo/` zero-dependency TypeScript matches existing demo architecture.
  3. **Declared dependencies (`package.json`):** No runtime validation or form library is declared in `package.json`.
  - **Conclusion:** A small, zero-dependency pure helper module in `demo/src/context-biasing.ts` avoids duplicating context normalisation/formatting logic across the standalone demo and the VitePress demo component.
