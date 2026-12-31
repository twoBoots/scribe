# Specification: Scribe Core (`scribe-core`)

## Overview
Defines the framework-agnostic browser speech-to-text core (`createScribe`) for running Telegram's TinyASR via WebAssembly and Web Workers, including asset loading/caching, live microphone streaming, audio buffer transcription, observable state transitions, and deterministic cleanup.

## Requirements

### Asset Loading & Caching
- GIVEN a configured `wasmUrl` and `modelUrl` with caching enabled and browser Cache API available
  WHEN `load()` is called for the first time
  THEN the assets are fetched, streaming progress updates are emitted via state (`status: 'loading'`, `progress`), the responses are stored in the Cache API, and the controller transitions to `status: 'ready'`.

- GIVEN assets previously stored in the browser Cache API
  WHEN `load()` is called again with the same URLs
  THEN the assets are served from Cache API without issuing network requests and the controller transitions to `status: 'ready'`.

- GIVEN an environment where Cache API is unavailable or throws an error
  WHEN `load()` is called
  THEN the loader transparently falls back to uncached `fetch` without failing the load.

- GIVEN a network failure or non-OK HTTP response while fetching WASM or model assets
  WHEN `load()` is called
  THEN the controller transitions to `status: 'error'` with a `ScribeError` carrying code `ASSET_LOAD_FAILED` and rejects the `load()` promise.

- GIVEN a `load()` call that is already in progress
  WHEN `load()` is called concurrently a second time
  THEN the existing in-flight load promise is reused without triggering duplicate downloads or duplicate runtime initialization.

### Live Microphone Streaming
- GIVEN a ready controller and granted microphone permission
  WHEN `start()` is called
  THEN microphone audio is captured, resampled to 16 kHz mono Float32 PCM chunks, streamed to the TinyASR runtime, and the controller transitions to `status: 'listening'`.

- GIVEN an idle (unloaded) controller
  WHEN `start()` is called
  THEN the controller automatically runs `load()` before starting microphone capture.

- GIVEN an active listening session
  WHEN the runtime emits partial and final transcript updates
  THEN `partialTranscript`, `transcript`, and `segments` in state update immediately and all registered subscribers are notified.

- GIVEN an active listening session where the runtime emits typed streaming events (`partial`, `commit`, `replace`, `final`)
  WHEN each event arrives via `onEvent`
  THEN the controller appends a timestamped `ScribeTranscriptEvent` (with monotonic `id`, `kind`, `source`, `text`, optional `segments`, and `timestampMs`) to `state.events`, updates `transcript` and `segments` incrementally on `commit` and `replace`, updates `partialTranscript` on `partial`, and notifies all subscribers.

- GIVEN an active listening session
  WHEN `stop()` is called
  THEN microphone tracks and audio nodes are released, the runtime stream is flushed for any remaining final transcript, and the controller transitions back to `status: 'ready'`.

- GIVEN a user denying microphone permission
  WHEN `start()` is called
  THEN no orphaned media tracks or audio contexts remain open, the controller transitions to `status: 'error'` with a `ScribeError` carrying code `PERMISSION_DENIED`, and `start()` rejects.

- GIVEN a controller configured with `options.context` or invoked with `start({ context })`
  WHEN `start()` initializes the runtime stream
  THEN the effective `ScribeContext` (per-call override if provided, otherwise the controller's active context) is forwarded to `runtime.startStream(context)`.

- GIVEN an active listening session
  WHEN `setContext(context)` is called with a `ScribeContext` or `null`
  THEN the controller updates its active context and immediately forwards it to `runtime.setContext(context)` so biasing updates or clears without restarting microphone capture.

- GIVEN an idle or ready controller (not currently listening)
  WHEN `setContext(context)` is called with a `ScribeContext` or `null`
  THEN the controller stores the updated active context for subsequent `start()` and `transcribe()` calls and resolves cleanly.

### Audio File & Buffer Transcription
- GIVEN a `Blob`, `ArrayBuffer`, or 16 kHz mono `Float32Array` audio input
  WHEN `transcribe(audio)` is called
  THEN the audio is normalized to 16 kHz mono Float32 PCM, transcribed via the TinyASR runtime while `status` is `'transcribing'`, state `transcript` and `segments` are updated, `status` returns to `'ready'`, and the final result is resolved.

- GIVEN an idle (unloaded) controller
  WHEN `transcribe(audio)` is called
  THEN the controller automatically runs `load()` before transcribing.

- GIVEN a controller configured with `options.context` or invoked with `transcribe(audio, { context })`
  WHEN `transcribe()` invokes the runtime
  THEN the effective `ScribeContext` (per-call override if provided, otherwise the controller's active context) is forwarded to `runtime.transcribeBuffer(pcm16k, context)`.

### Environment Safety, State & Cleanup
- GIVEN a non-browser or unsupported environment (such as SSR without `Worker` or `navigator.mediaDevices`)
  WHEN `start()` or default worker runtime initialization is invoked
  THEN a typed `ScribeError` with code `UNSUPPORTED_ENVIRONMENT` is surfaced without throwing untyped reference errors.

- GIVEN a controller with accumulated transcripts or an error state
  WHEN `reset()` is called
  THEN `partialTranscript`, `transcript`, `segments`, and `error` are cleared while keeping the loaded model ready (and preserving active `loading`/`listening`/`transcribing` states).

- GIVEN a controller with recorded `state.events`
  WHEN `reset()` is called
  THEN `state.events` is cleared to an empty array alongside `partialTranscript`, `transcript`, `segments`, and `error`.

- GIVEN a controller in any state (including loading or listening)
  WHEN `destroy()` is called
  THEN active microphone capture is stopped, in-flight loads are aborted, the runtime/worker is disposed, and subsequent lifecycle calls reject with `ScribeError` code `INVALID_STATE`.

- GIVEN a destroyed controller
  WHEN `setContext(context)` is called
  THEN the call rejects with a `ScribeError` carrying code `INVALID_STATE`.
