# Design: Vue 3 Adapter (`useScribe`)

## Architecture Overview
The Vue 3 adapter is a thin, reactive bridge over `createScribe(options)` from `src/core/scribe.ts`. It owns no ASR, audio, or caching logic; instead, it mirrors `ScribeState` into Vue `shallowRef`s exposed as `readonly` refs, forwards lifecycle calls to the underlying `ScribeController`, and binds teardown to Vue's effect-scope lifecycle.

```
Vue Component / effectScope()
        │
        ▼
  useScribe(options)  ──►  createScribe(options)  [src/core/scribe.ts]
        │                         │
        ├── shallowRef + readonly ◄── controller.subscribe(syncState)
        ├── bound methods (load, start, stop, transcribe, reset, destroy)
        └── onScopeDispose() ──► unsubscribe() + controller.destroy()
```

## Module Breakdown

### `src/vue/use-scribe.ts`
- **Options Type**:
  ```ts
  export type UseScribeOptions = ScribeOptions;
  ```
- **Return Type**:
  ```ts
  export interface UseScribeReturn {
    status: Readonly<ShallowRef<ScribeStatus>>;
    isReady: Readonly<ShallowRef<boolean>>;
    isListening: Readonly<ShallowRef<boolean>>;
    isLoading: Readonly<ShallowRef<boolean>>;
    progress: Readonly<ShallowRef<DownloadProgress | null>>;
    partialTranscript: Readonly<ShallowRef<string>>;
    transcript: Readonly<ShallowRef<string>>;
    segments: Readonly<ShallowRef<TranscriptSegment[]>>;
    error: Readonly<ShallowRef<ScribeErrorLike | null>>;
    load: (signal?: AbortSignal) => Promise<void>;
    start: () => Promise<void>;
    stop: () => Promise<TranscriptionResult>;
    transcribe: (audio: ScribeAudioInput) => Promise<TranscriptionResult>;
    reset: () => void;
    destroy: () => Promise<void>;
  }
  ```
- **State Initialization & Synchronization**:
  - Instantiate `const controller = createScribe(options)`.
  - Read initial snapshot `const initial = controller.getState()`.
  - Create one `shallowRef` per field of `ScribeState` (`status`, `isReady`, `isListening`, `isLoading`, `progress`, `partialTranscript`, `transcript`, `segments`, `error`).
  - Use `shallowRef` rather than `ref` to avoid deep reactive proxying of `TranscriptSegment[]`, `DownloadProgress`, and `ScribeErrorLike` instances, since `createScribe` emits new immutable snapshots on each update.
  - Wrap each ref in `readonly(...)` on the returned object so consumers cannot mutate internal state directly while retaining full reactivity and destructuring ergonomics.
  - Register `const unsubscribe = controller.subscribe((next) => { ... })` to update each `shallowRef.value` whenever the corresponding field changes.
- **Lifecycle & Scope Teardown**:
  - Define an idempotent `destroy = async (): Promise<void>` function that invokes `unsubscribe()` and awaits `controller.destroy()`.
  - Check `if (getCurrentScope())` before calling `onScopeDispose(() => { void destroy(); })`.
    - Inside Vue components (`setup()` / `<script setup>`) or explicit `effectScope()` blocks, teardown runs automatically, preventing leaked media tracks and Web Workers.
    - Outside an active effect scope (e.g., standalone scripts or SSR helpers), `useScribe` does not trigger Vue's `[Vue warn]: onScopeDispose() is called when there is no active effect scope` warning; callers retain manual control via `destroy()`.
- **Bound Methods**:
  - `load`, `start`, `stop`, `transcribe`, `reset`, and `destroy` are returned as standalone closures delegating to `controller`, so destructuring `const { start, stop, transcript } = useScribe(...)` always works safely.

### `src/vue/index.ts`
- Re-exports `useScribe` along with `UseScribeOptions`, `UseScribeReturn`, and commonly used core types (`ScribeOptions`, `ScribeStatus`, `ScribeErrorCode`, `ScribeErrorLike`, `DownloadProgress`, `TranscriptSegment`, `TranscriptionResult`, `ScribeAudioInput`).

## SSR & Environment Safety
- `useScribe(options)` only calls `createScribe(options)`, `shallowRef`, `readonly`, `getCurrentScope`, and `onScopeDispose` during initialization.
- Neither `createScribe` nor `useScribe` touches `window`, `navigator`, `AudioContext`, `Worker`, or `caches` at creation time.
- Browser-dependent operations (`start()`, default worker initialization in `load()` / `transcribe()`) fail gracefully with a typed `ScribeError` (`UNSUPPORTED_ENVIRONMENT`), updating the reactive `error` ref and rejecting the returned promise.

## Packaging & Bundler Configuration
- **`package.json`**:
  - Add `./vue` export entry:
    ```json
    "./vue": {
      "types": "./dist/vue/index.d.mts",
      "import": "./dist/vue/index.mjs"
    }
    ```
  - Add optional peer dependency:
    ```json
    "peerDependencies": {
      "vue": "^3.3.0"
    },
    "peerDependenciesMeta": {
      "vue": {
        "optional": true
      }
    }
    ```
  - Add `vue` to `devDependencies` so TypeScript typechecking, `tsdown` `.d.mts` generation, and Vitest tests run against the real Vue 3 reactivity runtime.
- **`tsdown.config.ts`**:
  - Add `'vue/index': 'src/vue/index.ts'` to `entry`.
  - Add `external: ['vue']` so `vue` is never bundled into `dist/vue/index.mjs`.

## Reuse Check
- **`useScribe` (`src/vue/use-scribe.ts`)**:
  1. **The codebase**: `src/core/scribe.ts` already implements `createScribe(options)` covering asset loading/caching, microphone streaming, buffer transcription, error normalization, and deterministic disposal. `useScribe` reuses `createScribe` directly and only adds the thin Vue 3 reactivity and scope-disposal adapter layer, which does not yet exist in the codebase.
  2. **Preferred libraries (`.cooper/definition/tech-stack.md`)**: `Preferred Libraries` is currently empty, so this lookup step is skipped.
  3. **Declared dependencies (`package.json`)**: `package.json` currently declares no runtime or peer dependencies. Declaring `vue` as an optional `peerDependency` (and `devDependency` for testing/build) aligns with `.cooper/definition/tech-stack.md` ("Target Frameworks: Vue, React, Svelte (as optional peer dependencies)"). `useScribe` relies solely on Vue 3's built-in reactivity primitives (`shallowRef`, `readonly`, `getCurrentScope`, `onScopeDispose`) rather than adding any third-party composable library.

## Testing Strategy
- Unit tests live in `src/vue/use-scribe.test.ts` and run in Vitest (`environment: 'node'`), verifying SSR safety natively without requiring a DOM environment.
- Use injected `runtimeFactory`, `micCaptureFactory`, `fetcher`, and `audioDecoder` mocks on `ScribeOptions` (consistent with `src/core/` tests) to deterministically test:
  - Initial ref values and `readonly` protection.
  - Reactive updates across `load` (with `progress`), `start` (partial + final transcripts and `segments`), `stop`, `transcribe`, `reset`, and `error` states.
  - Destructured method invocation.
  - Automatic cleanup via `effectScope().stop()` (`onScopeDispose`) releasing mic capture and disposing the runtime.
  - Standalone usage outside an effect scope without warnings, plus idempotent manual `destroy()`.
  - SSR / unsupported environment error propagation into `error` ref and rejected promise.
  - Public exports from `src/vue/index.ts`.
