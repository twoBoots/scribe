# Design: Browser Demo Playground

## Architecture Overview
The playground is a thin, framework-agnostic TypeScript web app under `demo/` that consumes `@twoBoots/scribe` (`src/core/index.ts`) directly. Business logic, state coordination, cache inspection, error formatting, and offline simulation live in pure TypeScript modules so Vitest can test them in the existing `node` test environment without adding DOM test dependencies.

```
demo/
├── index.html               # Static HTML shell using relative asset paths
├── styles.css               # Minimal responsive layout and state styling
├── README.md                # Local run, mock mode, and static hosting guide
└── src/
    ├── config.ts            # Default Telegram TinyASR URLs, mode, validation
    ├── messages.ts          # speak-like-me status labels and ScribeError banners
    ├── cache-status.ts      # Cache API hit/miss probe and tracked fetch wrapper
    ├── mock-runtime.ts      # Deterministic offline TinyAsrRuntime + mic + fetcher
    ├── controller.ts        # Playground state machine wrapping createScribe
    ├── view.ts              # Thin DOM adapter binding controller state/actions
    └── main.ts              # Browser entrypoint wiring view to document
```

## Key Decisions

### 1. Zero-Dependency Static Build with `tsdown`
The repository already uses `tsdown` (Rolldown/Oxc). Building `demo/src/main.ts` as an ESM browser bundle into `demo/dist/` alongside `index.html` and `styles.css` avoids adding Vite or framework dependencies to `package.json`. All asset references in `demo/index.html` use relative paths (`./styles.css`, `./main.js`) so `demo/dist/` works at a root URL or under a VitePress sub-path (such as `/scribe/demo/`).

### 2. Live Mode vs. Offline Mock Mode
- **Live mode (default):** Pre-populates `wasmUrl` and `modelUrl` with configurable defaults pointing to official Telegram TinyASR asset URLs (plus an optional `workerUrl` field). Users can override URLs at runtime to point at local or self-hosted mirrors.
- **Offline mock mode:** Injects `runtimeFactory`, `micCaptureFactory`, `audioDecoder`, and a simulated chunked `fetcher` into `createScribe`. This exercises the real `createScribe` state machine, progress events, Cache API reads/writes, partial/final streaming, file transcription, and error paths without network access or a physical microphone.

### 3. Observing Cache API Hits and Misses Without Changing `src/core/`
`createScribe` delegates asset loading to `loadScribeAssets` using `DEFAULT_CACHE_NAME` (`"scribe-tinyasr-v1"`). `loadAsset` reads from `CacheStorage` first and only invokes `options.fetcher` on a cache miss.
- Before calling `load()`, `inspectCacheStatus()` checks `CacheStorage` (if available) for the configured `wasmUrl` and `modelUrl`.
- `createTrackedFetcher()` wraps `fetch` and records which asset URLs hit the network during `load()`.
- Combining both yields an accurate per-asset badge: `Cache hit`, `Network (cached)`, `Network (no Cache API)`, or `Idle`.

### 4. Voice & Copy Enforcement (`speak-like-me`)
All UI labels, status text, error banners, and `demo/README.md` prose are centralised in `demo/src/messages.ts` and verified by unit tests:
- Direct, actionable instructions (state what failed and the next step).
- Australian English (`-ise`, e.g., `initialise`, `finalise`, `normalise`).
- Zero em-dashes in any user-facing string.

## Module Contracts

### `demo/src/config.ts`
- `DEFAULT_WASM_URL`: Default official Telegram TinyASR WASM asset URL.
- `DEFAULT_MODEL_URL`: Default official Telegram TinyASR `*.tzf.gz` model pack URL.
- `DemoMode`: `"live" | "mock"`.
- `DemoConfig`: `{ mode: DemoMode; wasmUrl: string; modelUrl: string; language: string; cacheEnabled: boolean }`.
- `validateDemoConfig(config: DemoConfig): string | null`: Rejects empty URLs or unsupported schemes in `live` mode with an actionable error message.

### `demo/src/messages.ts`
- `STATUS_LABELS`: Map of `ScribeStatus` to concise UI labels (`Idle`, `Loading model`, `Ready`, `Listening`, `Transcribing`, `Error`).
- `formatScribeError(error: unknown): { title: string; detail: string; code: ScribeErrorCode | "UNKNOWN" }`: Maps every `ScribeErrorCode` (`PERMISSION_DENIED`, `UNSUPPORTED_ENVIRONMENT`, `ASSET_LOAD_FAILED`, `ENGINE_INIT_FAILED`, `TRANSCRIPTION_FAILED`, `INVALID_STATE`) to concise, actionable recovery guidance.

### `demo/src/cache-status.ts`
- `CacheIndicator`: `"idle" | "hit" | "miss" | "unavailable"`.
- `AssetCacheState`: `{ wasm: CacheIndicator; model: CacheIndicator }`.
- `inspectCacheStatus(...)` and `createTrackedFetcher(...)`: Determine hit/miss status safely when `caches` is unavailable or throws.

### `demo/src/mock-runtime.ts`
- `createMockScribeHarness(options?)`: Returns `{ fetcher, runtimeFactory, micCaptureFactory, audioDecoder }` for deterministic offline simulation, including simulated chunked download progress and configurable fault injection for testing error banners.

### `demo/src/controller.ts`
- `DemoState`: `{ config: DemoConfig; scribe: ScribeState; cache: AssetCacheState; banner: DemoBanner | null; selectedFileName: string | null }`.
- `createDemoController(deps?)`: Manages `createScribe` lifecycle, recreates the controller cleanly (calling `destroy()` first) when config changes, exposes `load()`, `toggleRecording()`, `transcribeFile(file)`, `reset()`, `clearCache()`, `updateConfig(patch)`, `subscribe(listener)`, and `destroy()`.

### `demo/src/view.ts`
- `mountDemoView(root, controller)`: Binds DOM inputs, buttons, progress bar, cache badge, transcript/partial output, file input, and error banner to `DemoController` and returns a `dispose()` cleanup function.

## Reuse Check

### `demo/src/config.ts` (URL defaults and validation)
1. **Codebase (`src/core/`):** `ScribeOptions` defines `wasmUrl` and `modelUrl` types, but `src/core/` intentionally ships no hardcoded model URLs or form validation helpers.
2. **Preferred libraries (`tech-stack.md`):** Empty (skipped).
3. **Declared dependencies (`package.json`):** None; standard `URL` constructor covers validation without adding a schema library.

### `demo/src/messages.ts` (UI status labels and error banner formatting)
1. **Codebase (`src/core/`):** Reuses `isScribeError` and `ScribeErrorCode` from `src/core/errors.ts` and `src/core/types.ts`. Core errors carry developer-facing technical messages rather than UI banner copy tailored to the playground.
2. **Preferred libraries (`tech-stack.md`):** Empty (skipped).
3. **Declared dependencies (`package.json`):** None.

### `demo/src/cache-status.ts` (Cache API hit/miss indicator)
1. **Codebase (`src/core/`):** Reuses `DEFAULT_CACHE_NAME` from `src/core/asset-loader.ts`. `DownloadProgress` does not expose a `fromCache` flag, and modifying `src/core/` is out of scope for this track.
2. **Preferred libraries (`tech-stack.md`):** Empty (skipped).
3. **Declared dependencies (`package.json`):** None; uses standard browser `CacheStorage` and `fetch` APIs.

### `demo/src/mock-runtime.ts` (Offline simulation harness)
1. **Codebase (`src/core/`):** Reuses `TinyAsrRuntime`, `MicCaptureController`, `ScribeAudioInput`, and `TranscriptionResult` types from `src/core/types.ts`. Existing fakes live inside `src/core/*.test.ts` and are test-only rather than reusable browser-safe simulation helpers.
2. **Preferred libraries (`tech-stack.md`):** Empty (skipped).
3. **Declared dependencies (`package.json`):** None.

### `demo/src/controller.ts` & `demo/src/view.ts` (Playground state and DOM binding)
1. **Codebase (`src/core/`):** Reuses `createScribe` and all state/controller contracts from `src/core/index.ts`. No UI or adapter packages exist in this branch.
2. **Preferred libraries (`tech-stack.md`):** Empty (skipped).
3. **Declared dependencies (`package.json`):** None; plain TypeScript DOM APIs keep the playground minimal and zero-dependency.
