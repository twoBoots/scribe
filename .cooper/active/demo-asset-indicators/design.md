# Design: Demo Asset Load Indicators & Load Button Visibility (`demo-asset-indicators`)

## Architecture Overview

`loadScribeAssets` in `src/core/asset-loader.ts` loads assets sequentially in deterministic order (`wasm` -> `model` -> optional `vad`) and emits `DownloadProgress` (`{ asset, loaded, total, ratio }`) via `ScribeState`. Rather than modifying `scribe-core`'s public contract, both demos derive per-asset statuses from `ScribeState` snapshots using a pure state transition helper.

## Data Model

```ts
export type AssetLoadStatus = "idle" | "loading" | "loaded" | "error" | "skipped";

export interface AssetIndicators {
  wasm: AssetLoadStatus;
  model: AssetLoadStatus;
  vad: AssetLoadStatus;
}
```

### Transition Rules (`reduceAssetIndicators(prev, state, urls)`)
1. **Initial state** (`createInitialAssetIndicators(hasVad)`):
   - `{ wasm: "idle", model: "idle", vad: hasVad ? "idle" : "skipped" }`.
2. **When `state.isReady` is `true`** (`status` in `"ready" | "listening" | "transcribing"`):
   - `{ wasm: "loaded", model: "loaded", vad: hasVad ? "loaded" : "skipped" }`.
3. **When `state.status === "loading"`**:
   - `progress === null`: `{ wasm: "loading", model: "idle", vad: hasVad ? "idle" : "skipped" }`.
   - `progress.asset === "wasm"`: `wasm` is `progress.ratio === 1 ? "loaded" : "loading"`, `model` is `"idle"`, `vad` is `hasVad ? "idle" : "skipped"`.
   - `progress.asset === "model"`: `wasm` is `"loaded"`, `model` is `progress.ratio === 1 ? "loaded" : "loading"`, `vad` is `hasVad ? "idle" : "skipped"`.
   - `progress.asset === "vad"`: `wasm` is `"loaded"`, `model` is `"loaded"`, `vad` is `progress.ratio === 1 ? "loaded" : "loading"`.
4. **When `state.status === "error"`**:
   - If `error.code === "ASSET_LOAD_FAILED"`, identify the failed asset by matching `urls.wasmUrl`, `urls.modelUrl`, or `urls.vadUrl` in `error.message` (falling back to the asset currently marked `"loading"` or `"wasm"`). Mark prior assets `"loaded"` if already loaded, and mark the failed asset `"error"`.
   - If `error.code === "ENGINE_INIT_FAILED"`, mark non-skipped assets `"error"` so users clearly see WASM/model initialization failed.
   - Other runtime errors (e.g., `PERMISSION_DENIED`, `TRANSCRIPTION_FAILED`) preserve the current asset indicators (so already-loaded assets stay green).
5. **When `state.status === "idle"`**:
   - Reset to initial state (`createInitialAssetIndicators(hasVad)`).

## UI Integration

1. **VitePress Demo (`docs/components/ScribeDemo.vue` & `docs/components/demo-controller.ts`)**:
   - Export `createInitialAssetIndicators` and `reduceAssetIndicators` from `docs/components/demo-controller.ts` (and reuse or mirror in `demo/src/`).
   - Hide the **Load Model** button via `v-if="!state.isReady"` (reappears automatically when `rebuildController()` runs on URL/mode change and resets state to `idle`).
   - Display three colour-coded indicator pills (`WASM`, `Model`, `VAD`) with `data-asset` and `data-asset-status` attributes and accessible status text:
     - `idle`: neutral grey dot & border
     - `loading`: amber dot & border
     - `loaded`: green dot & border
     - `error`: red dot & border
     - `skipped`: muted grey dashed border (`VAD: Skipped`)

2. **Standalone Browser Playground (`demo/index.html`, `demo/styles.css`, `demo/src/controller.ts`, `demo/src/view.ts`)**:
   - Track `assets: AssetIndicators` on `DemoState`, initialized via `createInitialAssetIndicators(hasVad)` and updated on every `scribe.subscribe` snapshot; reset on `updateConfig()` and `clearCache()`.
   - In `demo/src/view.ts`, set `loadBtn.hidden = scribe.isReady` so the **Load assets** button disappears once loaded and reappears on config change or cache clear.
   - Add `data-scribe="asset-wasm"`, `data-scribe="asset-model"`, `data-scribe="asset-vad"` indicator pills in `demo/index.html` styled with `[data-asset-status="idle|loading|loaded|error|skipped"]` colours in `demo/styles.css`.

## Reuse Check
- **`reduceAssetIndicators` / `createInitialAssetIndicators`**:
  1. Codebase: `demo/src/cache-status.ts` tracks Cache API hit/miss (`hit | miss | unavailable`) for `wasm` and `model`, not load/init lifecycle (`idle | loading | loaded | error | skipped`) across `wasm`, `model`, and `vad`. Writing a small pure reducer (~45 lines) in `docs/components/demo-controller.ts` (or a shared internal helper imported by both `docs/` and `demo/`) avoids duplicating logic across the two demos.
  2. Preferred libraries (`tech-stack.md`): Empty — skipped.
  3. Declared dependencies (`package.json`): None provide a Scribe-specific asset state reducer.
