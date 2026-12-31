# Specification: Browser Demo Playground (`browser-demo`)

## Overview
Defines the interactive browser playground under `demo/` that demonstrates `@twoBoots/scribe` end-to-end in a browser, including configurable TinyASR asset URLs, offline mock mode, download progress with Cache API hit/miss status, live microphone transcription, audio file upload transcription, reset/clear controls, actionable error banners, and static build output for GitHub Pages hosting.

## Requirements

### Asset Configuration & Runtime Modes
- GIVEN the playground loads for the first time
  WHEN no custom URLs have been entered
  THEN the WASM URL and `*.tzf.gz` model pack URL inputs are pre-populated with sensible defaults pointing to official Telegram TinyASR assets, and the user can switch between live mode and offline mock mode.

- GIVEN the user updates the WASM URL, model URL, cache toggle, or runtime mode
  WHEN the configuration is applied
  THEN any active Scribe controller is destroyed cleanly before creating a new controller with the updated configuration.

- GIVEN live mode is selected with an empty or malformed WASM or model URL
  WHEN the user attempts to load assets or start transcription
  THEN validation fails before issuing network requests and displays an actionable error banner explaining which URL is invalid.

- GIVEN offline mock mode is enabled
  WHEN the user loads assets, records from the microphone, or uploads an audio file
  THEN the playground runs `createScribe` with a deterministic local mock runtime, mock microphone capture, and simulated chunked fetcher without requiring external network access or microphone hardware.

### Download Progress & Cache Status
- GIVEN assets are not present in the browser Cache API
  WHEN the user loads assets
  THEN the progress bar updates live with byte/percentage progress as assets stream in, and the cache status indicator reports a cache miss (`Network`).

- GIVEN assets are already cached in the browser Cache API
  WHEN the user loads assets with the same URLs and caching enabled
  THEN the cache status indicator reports a cache hit (`Cache hit`) without issuing network fetches.

- GIVEN the browser Cache API is unavailable or throws an error
  WHEN the user loads assets
  THEN the cache status indicator reports Cache API unavailable while loading proceeds via uncached fetch.

- GIVEN the browser playground finishes loading TinyASR assets (`isReady: true`)
  WHEN the controls render
  THEN the Load assets button is hidden, and it reappears whenever configuration changes or the cache is cleared.

- GIVEN the browser playground renders per-asset status indicators for WASM, Model, and VAD
  WHEN assets transition across `idle`, `loading`, `loaded`, `error`, or `skipped` (when `vadUrl` is blank)
  THEN each indicator displays its corresponding colour state and concise status label.

### Live Microphone Recording
- GIVEN the playground is ready or idle with valid configuration
  WHEN the user toggles microphone recording on
  THEN `createScribe().start()` is invoked, the recording toggle switches to an active stop state, and live partial and final transcripts render in real time as they arrive.

- GIVEN an active live recording session
  WHEN the user toggles microphone recording off
  THEN `createScribe().stop()` is invoked, microphone capture stops, any flushed final transcript is appended, and the toggle returns to its idle record state.

- GIVEN a long listening session in the browser playground (live or offline mock mode)
  WHEN VAD commits sentences or the model emits rewrites mid-session
  THEN Clean mode renders a chronological history of completed sentences with the live partial transcript shown separately.

- GIVEN the user enables the Full events mode toggle in the browser playground
  WHEN transcription events are recorded during a session
  THEN an interleaved timeline renders every `partial`, `commit`, `replace`, and `final` event with colour-coded badges, model/VAD source tags, and relative timestamps.

- GIVEN the browser playground renders a collapsible Context Biasing panel
  WHEN the user enters `title`, `description`, `caption`, or `score` and applies or clears context (before or during an active listening session)
  THEN the playground normalises the input via `demo/src/context-biasing.ts`, invokes `controller.setContext(...)`, and displays the active biasing summary without restarting microphone capture.

### Audio File Upload Transcription
- GIVEN a user selects an audio file via the file input
  WHEN transcription is triggered
  THEN the selected file is passed to `createScribe().transcribe(file)`, the status reflects active transcription, and the resulting transcript and segments render upon completion.

### Reset & Clear Controls
- GIVEN accumulated partial/final transcripts or a displayed error banner
  WHEN the user activates the reset transcript control
  THEN `createScribe().reset()` is called, transcripts and error banners are cleared, and any loaded model remains ready.

- GIVEN cached TinyASR assets in the browser Cache API
  WHEN the user activates the clear cache control
  THEN the Scribe cache bucket is deleted, cache status resets to idle, and subsequent loads fetch fresh assets.

### Error Banners & Copy Standards
- GIVEN a `ScribeError` with code `PERMISSION_DENIED`, `UNSUPPORTED_ENVIRONMENT`, `ASSET_LOAD_FAILED`, `ENGINE_INIT_FAILED`, `TRANSCRIPTION_FAILED`, or `INVALID_STATE`
  WHEN the controller enters an error state or an action rejects
  THEN a visible error banner renders with a concise title and actionable next step tailored to that error code.

- GIVEN any user-facing UI label, status badge, error banner, or demo README instruction
  WHEN copy is rendered or published
  THEN the copy uses direct, concise phrasing, Australian English (`-ise` spelling), and contains zero em-dashes.

### Static Build & Hosting Output
- GIVEN the static demo build command is executed
  WHEN the build completes
  THEN `demo/dist/` contains a self-contained static bundle (`index.html`, `styles.css`, and compiled browser JS) using relative asset paths suitable for standalone static hosting or embedding inside a GitHub Pages VitePress docs site.
