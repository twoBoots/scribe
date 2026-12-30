# Design: React Adapter (`useScribe`)

## Overview
The `react-adapter` capability wraps `@twoBoots/scribe/core`'s `createScribe(options)` controller in a thin, idiomatic React 18/19 hook (`useScribe`) exported from `@twoBoots/scribe/react`. The adapter delegates all ASR lifecycle, audio capture, and state transition logic to `createScribe`, focusing strictly on React store synchronization, callback stability, StrictMode-safe cleanup, SSR safety, and bundle isolation.

## Reuse Check
Per `.cooper/definition/workflow.md` (`Reuse Before Building`), each new primitive introduced by this track was checked against the three sources in order:

1. **`useScribe` hook (`src/react/use-scribe.ts`) & `@twoBoots/scribe/react` entrypoint (`src/react/index.ts`)**:
   - **Codebase**: `src/core/scribe.ts` already provides `createScribe(options)` returning a `ScribeController` with `getState()`, `subscribe(listener)`, and all lifecycle methods (`load`, `start`, `stop`, `transcribe`, `reset`, `destroy`). `useScribe` directly reuses `createScribe` and `ScribeOptions` / `ScribeState` / `ScribeController` types without duplicating state management or ASR orchestration. However, no React hook binding exists in the codebase yet.
   - **Preferred libraries (`.cooper/definition/tech-stack.md`)**: `Preferred Libraries` is empty; skipped.
   - **Declared dependencies (`package.json`)**: `package.json` currently declares only build/lint/test devDependencies (`tsdown`, `typescript`, `vitest`, `@vitest/coverage-v8`, `oxlint`, `oxfmt`) and no `react` peerDependency. Using React's built-in `useSyncExternalStore`, `useRef`, `useEffect`, and `useCallback` (available in React 18+ and 19+) avoids adding third-party state libraries such as `use-sync-external-store` shim packages. Declaring `react` as an optional `peerDependency` (`>=18.0.0`, `peerDependenciesMeta.react.optional = true`) and adding `react` / `react-dom` / `@types/react` / `@types/react-dom` (plus a DOM test environment package such as `happy-dom` or `jsdom`) as `devDependencies` aligns with `.cooper/definition/tech-stack.md` ("Target Frameworks: Vue, React, Svelte (as optional peer dependencies)").

## Architecture & Component Breakdown

### File Structure
```text
src/
└── react/
    ├── index.ts            # Public barrel for @twoBoots/scribe/react
    ├── use-scribe.ts       # useScribe hook implementation & public types
    └── use-scribe.test.ts  # Unit tests (client reactivity, StrictMode, SSR)
```

### Public API Contract

```ts
import type {
  ScribeAudioInput,
  ScribeOptions,
  ScribeState,
  TranscriptionResult,
} from "../core/types.js";

export type UseScribeOptions = ScribeOptions;

export interface UseScribeReturn extends ScribeState {
  load: (signal?: AbortSignal) => Promise<void>;
  start: () => Promise<void>;
  stop: () => Promise<TranscriptionResult>;
  transcribe: (audio: ScribeAudioInput) => Promise<TranscriptionResult>;
  reset: () => void;
  destroy: () => Promise<void>;
}

export function useScribe(options: UseScribeOptions): UseScribeReturn;
```

- **Flat Reactive State**: `useScribe` spreads the `ScribeState` snapshot (`status`, `isReady`, `isListening`, `isLoading`, `progress`, `partialTranscript`, `transcript`, `segments`, `error`) at the top level of the returned object alongside the action methods.
- **Re-exported Types**: `src/react/index.ts` exports `useScribe`, `UseScribeOptions`, `UseScribeReturn`, and commonly needed core types (`ScribeOptions`, `ScribeState`, `ScribeStatus`, `ScribeAudioInput`, `ScribeErrorCode`, `ScribeErrorLike`, `DownloadProgress`, `TranscriptSegment`, `TranscriptionResult`) for ergonomic TypeScript usage from a single `@twoBoots/scribe/react` import.

### Store Synchronization (`useSyncExternalStore`)

1. **Snapshot Stability**:
   - `createScribe`'s `getState()` returns the exact same `ScribeState` object reference between emissions and replaces it with a new object reference whenever `emit()` runs.
   - Passing `() => getController().getState()` as `getSnapshot` guarantees referential equality across renders when state has not changed, avoiding unnecessary re-renders or tearing in React concurrent rendering.

2. **SSR-Safe `getServerSnapshot`**:
   - Define a module-level, frozen constant `SERVER_SNAPSHOT: ScribeState`:
     ```ts
     const SERVER_SNAPSHOT: ScribeState = Object.freeze({
       status: "idle",
       isReady: false,
       isListening: false,
       isLoading: false,
       progress: null,
       partialTranscript: "",
       transcript: "",
       segments: Object.freeze([]) as unknown as TranscriptSegment[],
       error: null,
     });
     ```
   - `getServerSnapshot` returns `SERVER_SNAPSHOT` without instantiating `createScribe` or accessing `window`, `navigator`, or `Worker`.
   - Returning a stable cached reference satisfies React 18/19's requirement that `getServerSnapshot` does not allocate a new object on every call.

### Controller Lifetime & React StrictMode Safety

React 18 and 19 `<StrictMode>` executes mount -> effect cleanup -> remount while preserving the component's `useRef` container. A naive `useRef(createScribe(options))` paired with `useEffect(() => () => { controller.destroy(); }, [])` leaves the ref pointing to a permanently destroyed controller on the simulated remount.

To handle `<StrictMode>` cleanly:

1. **Lazy Controller Accessor (`getController`)**:
   - Store `optionsRef = useRef(options)` (updated on render so lazy recreation uses current options) and `controllerRef = useRef<ScribeController | null>(null)`.
   - `getController()` checks `if (!controllerRef.current) { controllerRef.current = createScribe(optionsRef.current); }` and returns `controllerRef.current`.
2. **Subscription Flow**:
   - `subscribe = useCallback((onStoreChange: () => void) => getController().subscribe(onStoreChange), [])`.
   - During `<StrictMode>`:
     - Initial mount: `subscribe` obtains `ctrl1` via `getController()` and registers `onStoreChange`.
     - Simulated unmount: React unsubscribes `onStoreChange` and runs `useEffect` cleanup, which captures `const ctrl = controllerRef.current`, sets `controllerRef.current = null`, and calls `void ctrl?.destroy()`.
     - Simulated remount: React re-invokes `subscribe`, which calls `getController()`. Because `controllerRef.current` is `null`, a fresh `ctrl2 = createScribe(optionsRef.current)` is instantiated and subscribed!
     - Real unmount: React unsubscribes and runs `useEffect` cleanup, destroying `ctrl2` and nulling `controllerRef.current`.
3. **Explicit `destroy()` Semantics**:
   - Calling the returned `destroy()` method while the component is mounted delegates to `controllerRef.current?.destroy() ?? Promise.resolve()` **without** clearing `controllerRef.current`.
   - This preserves `scribe-core`'s contract: calling `load()`, `start()`, `stop()`, or `transcribe()` after an explicit `destroy()` rejects with `ScribeError` code `INVALID_STATE` rather than silently spawning a new controller.

### Stable Action Methods
All six action methods (`load`, `start`, `stop`, `transcribe`, `reset`, `destroy`) are memoized with `useCallback(..., [])`:
- `load`: `(signal?: AbortSignal) => getController().load(signal)`
- `start`: `() => getController().start()`
- `stop`: `() => getController().stop()`
- `transcribe`: `(audio: ScribeAudioInput) => getController().transcribe(audio)`
- `reset`: `() => getController().reset()`
- `destroy`: `() => (controllerRef.current ? controllerRef.current.destroy() : Promise.resolve())`

Because they close only over `controllerRef` and `optionsRef`, their identities remain strictly equal (`===`) across all re-renders, making them safe to pass into memoized child components or `useEffect` dependency arrays.

## Build, Packaging & Testing Strategy

### `package.json`
- Add `"./react"` to `exports`:
  ```json
  "./react": {
    "types": "./dist/react/index.d.mts",
    "import": "./dist/react/index.mjs"
  }
  ```
- Add optional peer dependency:
  ```json
  "peerDependencies": {
    "react": ">=18.0.0"
  },
  "peerDependenciesMeta": {
    "react": {
      "optional": true
    }
  }
  ```
- Add `react`, `react-dom`, `@types/react`, `@types/react-dom`, and `happy-dom` (or `jsdom`) to `devDependencies` for typechecking, client DOM rendering tests, and SSR (`react-dom/server`) tests.

### `tsdown.config.ts`
- Add `'react/index': 'src/react/index.ts'` to `entry`.
- Add `external: ['react']` so React is imported as an external ESM specifier in `dist/react/index.mjs` and never bundled.

### Test Strategy (Vitest)
- Keep `vitest.config.ts` default `environment: 'node'` so existing `src/core/*.test.ts` tests stay fast.
- Test client hook behavior in `src/react/use-scribe.test.ts` (using `@vitest-environment happy-dom` or `jsdom` with `react-dom/client` `createRoot` + `act`) and SSR behavior in `src/react/use-scribe.ssr.test.ts` (in default `node` environment using `react-dom/server` `renderToString` without `window`/`navigator`).
- Verify >80% statements, branches, functions, and lines coverage across all `src/**/*.ts` modules via `npm run test:coverage`.
