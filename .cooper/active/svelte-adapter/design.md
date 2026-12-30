# Design: Svelte Adapter (`svelte-adapter`)

## Architecture Overview
The Svelte adapter is a thin reactive facade over `createScribe(options)` from `src/core/index.ts`. It lives in `src/svelte/` and is published as the `@twoBoots/scribe/svelte` subpath export.

```
src/svelte/
├── index.ts          # Public barrel for @twoBoots/scribe/svelte
├── use-scribe.ts     # useScribe() implementation & SvelteScribeStore contract
└── use-scribe.test.ts # Unit tests (store contract, lifecycle, onDestroy, SSR)
```

Because `createScribe` already owns the state machine, asset loading, microphone capture, audio decoding, worker orchestration, and error normalization, `useScribe` delegates all domain behavior to the core controller and focuses exclusively on:
1. Bridging `ScribeController`'s push-only `subscribe` into Svelte's `Readable<ScribeState>` contract.
2. Exposing bound lifecycle methods on the returned store object.
3. Hooking into Svelte's `onDestroy` lifecycle safely when called inside component initialization.

## Reuse Check
1. **`useScribe` reactive adapter (`src/svelte/use-scribe.ts`)**
   - **Codebase**: `src/core/scribe.ts` (`createScribe`) provides the underlying state machine, observable `subscribe(listener)` notifications, `getState()`, and lifecycle methods (`load`, `start`, `stop`, `transcribe`, `reset`, `destroy`). `useScribe` directly reuses `createScribe` rather than duplicating any state or runtime logic. No Svelte adapter or store wrapper exists in the codebase yet.
   - **Preferred libraries (`tech-stack.md`)**: `Preferred Libraries` in `.cooper/definition/tech-stack.md` is empty; this step is skipped.
   - **Declared dependencies (`package.json`)**: `package.json` currently has no runtime or peer dependencies. `svelte` is declared as an optional peer dependency (`^4.0.0 || ^5.0.0`, already approved in `.cooper/definition/tech-stack.md` under Target Frameworks) and added to `devDependencies` for typechecking and testing. Rather than importing `readable()` from `svelte/store` (which would add an unnecessary runtime wrapper and prevent synchronous access to `controller.getState()` or clean method attachment), `useScribe` implements the lightweight `Readable<ScribeState>` interface directly and imports only `onDestroy` from `svelte` and `type { Readable }` from `svelte/store`.

## Public API & Type Contracts

### `UseScribeOptions`
```ts
export type UseScribeOptions = ScribeOptions;
```
Preserves exact option parity with `createScribe(options)` across all framework adapters.

### `SvelteScribeStore`
```ts
import type { Readable } from "svelte/store";
import type {
  ScribeAudioInput,
  ScribeState,
  TranscriptionResult,
} from "../core/index.js";

export interface SvelteScribeStore extends Readable<ScribeState> {
  subscribe(run: (value: ScribeState) => void): () => void;
  load(signal?: AbortSignal): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<TranscriptionResult>;
  transcribe(audio: ScribeAudioInput): Promise<TranscriptionResult>;
  reset(): void;
  destroy(): Promise<void>;
}
```

### `useScribe(options: UseScribeOptions): SvelteScribeStore`
- Calls `const controller = createScribe(options);`.
- **Store `subscribe(run)` behavior**:
  1. Synchronously invokes `run(controller.getState())` immediately upon registration (satisfying the Svelte `Readable<T>` contract that `createScribe().subscribe` alone does not satisfy).
  2. Registers `run` with `controller.subscribe(run)` and returns the unsubscribe function.
  3. Calling the returned unsubscribe function detaches `run` so further state changes are no longer delivered to it.
- **Bound lifecycle methods**:
  - `load: (signal?: AbortSignal) => controller.load(signal)`
  - `start: () => controller.start()`
  - `stop: () => controller.stop()`
  - `transcribe: (audio: ScribeAudioInput) => controller.transcribe(audio)`
  - `reset: () => controller.reset()`
  - `destroy: () => controller.destroy()`
  - Binding/forwarding via arrow functions ensures destructuring (e.g. `const { start, stop } = useScribe(opts)`) works without `this`-binding bugs.

### Component Lifecycle & Teardown (`onDestroy`)
In both Svelte 4 and Svelte 5, calling `onDestroy` outside component initialization throws an error. `useScribe` handles this deterministically:

```ts
try {
  onDestroy(() => {
    void controller.destroy().catch(() => {
      // Suppress disposal rejections during component teardown.
    });
  });
} catch {
  // Called outside Svelte component initialization (e.g., module scope, SSR, or unit tests).
  // Caller is responsible for invoking destroy() manually when done.
}
```

- When called inside a Svelte component's `<script>` initialization, `onDestroy` registers cleanup so unmounting the component automatically stops microphone capture, aborts in-flight loads, and disposes the TinyASR runtime/worker.
- Because `controller.destroy()` is idempotent, calling `scribe.destroy()` manually before unmount does not cause errors when `onDestroy` later executes.
- When called outside component initialization, the caught error is intentionally ignored and `useScribe` returns a fully functional store whose lifecycle is managed manually via `destroy()`.

### Svelte 4 & Svelte 5 Interoperability
- **Svelte 4**: `$scribe` auto-subscribes via `scribe.subscribe`, reading reactive properties (`$scribe.status`, `$scribe.transcript`, `$scribe.isListening`, `$scribe.progress`, `$scribe.error`).
- **Svelte 5**: `$scribe` continues to work natively in both legacy and runes modes; runes consumers can also wrap the store with `fromStore(scribe)` from `svelte/store` since `SvelteScribeStore` strictly implements `Readable<ScribeState>`.

### SSR Safety
- `useScribe(options)` and module import perform zero browser-global access (`window`, `navigator`, `Worker`, `AudioContext`, `caches`).
- In Node/SSR environments, `useScribe(options)` returns a valid `SvelteScribeStore` whose initial state is `idle`, `subscribe(run)` emits the `idle` snapshot immediately, and invoking browser-dependent operations (`start()`, default worker initialization) surfaces typed `ScribeError` instances from `scribe-core` rather than throwing untyped `ReferenceError`s.

## Packaging & Bundling Configuration

### `package.json`
- Add subpath export:
  ```json
  "./svelte": {
    "types": "./dist/svelte/index.d.mts",
    "import": "./dist/svelte/index.mjs"
  }
  ```
- Add optional peer dependency:
  ```json
  "peerDependencies": {
    "svelte": "^4.0.0 || ^5.0.0"
  },
  "peerDependenciesMeta": {
    "svelte": {
      "optional": true
    }
  }
  ```
- Add `svelte` to `devDependencies` (e.g. `^5.0.0`) so `tsc --noEmit`, `tsdown` `.d.mts` generation, and Vitest tests resolve `svelte` and `svelte/store`.

### `tsdown.config.ts`
- Add `'svelte/index': 'src/svelte/index.ts'` to `entry`.
- Externalize Svelte imports (`external: [/^svelte(\/.*)?$/]`) so Svelte is never bundled into `dist/svelte/index.mjs`.

## Testing Strategy
Vitest runs in the `node` environment (which also naturally validates SSR safety):
- **Store contract tests**: Verify `subscribe(run)` emits initial `idle` state synchronously, emits subsequent transitions (`loading`, `ready`, `listening`, `transcribing`, `error`), supports multiple concurrent subscribers, and stops emitting after unsubscribe.
- **Lifecycle delegation tests**: Verify `load`, `start`, `stop`, `transcribe`, `reset`, and `destroy` delegate accurately to `createScribe` (including destructured invocation, `AbortSignal` forwarding, and returned `TranscriptionResult`).
- **Component teardown tests**: Mock `svelte`'s `onDestroy` via `vi.mock("svelte", ...)` to verify:
  - When `onDestroy` succeeds (inside component context), the registered callback invokes `destroy()` and disposes runtime/mic resources.
  - Cleanup is idempotent if `destroy()` was already called manually.
  - Rejection from a failing `dispose()` during `onDestroy` does not cause an unhandled promise rejection.
  - When `onDestroy` throws (outside component context), `useScribe` does not throw and returns a working store.
- **SSR safety tests**: Verify `useScribe` initializes cleanly in Node without browser globals and surfaces typed `UNSUPPORTED_ENVIRONMENT` `ScribeError` when `start()` is invoked without browser mocks.
- **Barrel export tests**: Verify `src/svelte/index.ts` exports `useScribe`.
- **Coverage & build verification**: Confirm >80% statements/branches/functions/lines via `CI=true npm run test:coverage`, plus `npm run typecheck`, `npm run lint`, and `npm run build` verifying `dist/svelte/index.mjs` and `dist/svelte/index.d.mts` keep `svelte` externalized.
