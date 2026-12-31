# Proposal: Demo Asset Load Indicators & Load Button Visibility (`demo-asset-indicators`)

## Summary
Improve the live-mode loading UX in both interactive demos (`docs/components/ScribeDemo.vue` and `demo/`) by hiding the **Load Model** / **Load assets** button once the model is loaded and displaying colour-coded status indicators for **WASM**, **Model**, and **VAD**.

## Rationale & User Benefit
Loading TinyASR in the browser fetches three separate assets (`tinyasr.wasm`, `*.tzf.gz` model pack, and optional `silero_vad.onnx.gz`). Currently:
- The **Load Model** button remains visible even after the model is already ready, creating visual clutter and implying another load action is required.
- Users only see a single transient progress string and cannot tell at a glance whether WASM, Model, and VAD have each loaded, are still downloading, failed, or were skipped.

Adding per-asset colour indicators (`idle`, `loading`, `loaded`, `error`, `skipped`) and hiding the load button once `isReady` is `true` gives immediate, clear feedback during and after initialization.

## Scope Boundaries

### In Scope
- Pure per-asset status reducer/tracker deriving `{ wasm, model, vad }` statuses from `ScribeState` transitions and configured URLs.
- **VitePress Interactive Demo (`docs/components/ScribeDemo.vue`)**:
  - Hide **Load Model** button once `state.isReady` is `true` (reappears when URLs/mode change and controller rebuilds).
  - Render colour-coded status pills with accessible labels (`WASM`, `Model`, `VAD`) reflecting `idle` (neutral), `loading` (amber), `loaded` (green), `error` (red), and `skipped` (muted grey when `vadUrl` is blank).
- **Standalone Browser Playground (`demo/`)**:
  - Hide **Load assets** button (`hidden = true`) once `scribe.isReady` is `true` (reappears when configuration changes or cache is cleared).
  - Render colour-coded status pills for `WASM`, `Model`, and `VAD` alongside existing cache status badges, with `speak-like-me` copy (direct, Australian English, zero em-dashes).
- Unit tests covering all indicator transitions, URL-change resets, and load button visibility.

### Out of Scope
- Changes to `@twoBoots/scribe/core` public API or `TinyAsrRuntime` protocol.
- Changes to framework adapters (`vue`, `react`, `svelte`).
