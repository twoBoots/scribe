# Implementation Plan: Demo Asset Load Indicators & Load Button Visibility (`demo-asset-indicators`)

## Phase 1: Pure Asset Indicator Reducer & VitePress Interactive Demo

- [x] Task: Asset Load Indicator Reducer (`docs/components/demo-controller.ts`) (3142ad2)
  - [x] Sub-task: Write unit tests in `docs/__tests__/demo.test.ts` covering `idle`, `loading` (`wasm` -> `model` -> `vad`), `loaded`, `error` (`ASSET_LOAD_FAILED` URL match, `ENGINE_INIT_FAILED`, and runtime error preservation), and `skipped` when `vadUrl` is blank (Red)
  - [x] Sub-task: Implement `createInitialAssetIndicators` and `reduceAssetIndicators` in `docs/components/demo-controller.ts` (Green)
  - [x] Sub-task: Refactor & verify strict types and >80% coverage (Refactor)
- [x] Task: VitePress Interactive Demo UI (`docs/components/ScribeDemo.vue`) (18926bb)
  - [x] Sub-task: Hide **Load Model** button when `state.isReady` is `true` and reappear on URL/mode rebuild
  - [x] Sub-task: Render colour-coded `WASM`, `Model`, and `VAD` status pills (`idle`, `loading`, `loaded`, `error`, `skipped`) with accessible labels and CSS colour states
  - [x] Sub-task: Verify `npm run docs:build` and `docs/__tests__/demo.test.ts` pass
- [x] Task: Phase 1 Verification & Checkpoint [checkpoint: 9eab8e3]

## Phase 2: Standalone Browser Playground (`demo/`)

- [x] Task: Playground Asset Indicator State & Load Button Visibility (`demo/src/controller.ts`, `demo/src/view.ts`, `demo/index.html`, `demo/styles.css`) (8d4ebc6)
  - [x] Sub-task: Write unit tests in `demo/src/controller.test.ts` and `demo/src/view.test.ts` verifying `state.assets` transitions, `loadBtn.hidden = true` when `isReady`, button reappearance on `updateConfig()`/`clearCache()`, and `data-asset-status` pill rendering (Red)
  - [x] Sub-task: Wire `assets: AssetIndicators` into `DemoController`, hide `loadBtn` when `isReady` in `demo/src/view.ts`, add `asset-wasm`/`asset-model`/`asset-vad` pills in `demo/index.html`, and style colour states in `demo/styles.css` (Green)
  - [x] Sub-task: Refactor, run full suite (`lint`, `format:check`, `typecheck`, `CI=true npm run test:coverage`, `build`, `build:demo`, `docs:build`), and verify `speak-like-me` copy compliance (Refactor)
- [x] Task: Phase 2 Verification & Checkpoint [checkpoint: cbb1ced]
