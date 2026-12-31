# Specification: TinyASR Worker (`tinyasr-worker`)

## Overview
Defines the concrete browser Web Worker runtime (`@twoBoots/scribe/worker`) that executes Telegram's TinyASR WebAssembly module, decompresses gzipped model packs, optionally initializes Silero VAD, and implements the typed worker message protocol for streaming and full-buffer speech-to-text transcription.

## Requirements

### Gzip Model & VAD Decompression
- GIVEN a gzip-compressed `ArrayBuffer` (starting with gzip magic bytes `0x1f 0x8b`) and an environment supporting `DecompressionStream('gzip')`
  WHEN the worker prepares a model or VAD asset during initialization
  THEN the buffer is decompressed into an uncompressed `ArrayBuffer` before being passed to the WASM engine.

- GIVEN an uncompressed `ArrayBuffer` (without gzip magic bytes)
  WHEN the worker prepares a model or VAD asset during initialization
  THEN the buffer is passed through unchanged without invoking `DecompressionStream`.

- GIVEN a gzip-compressed `ArrayBuffer` in an environment where `DecompressionStream` is unavailable and no custom decompressor is supplied
  WHEN decompression is attempted
  THEN a descriptive error is thrown and reported to the main thread as an `error` message carrying the `init` request `id`.

- GIVEN a malformed or truncated gzip `ArrayBuffer`
  WHEN decompression is attempted
  THEN decompression fails cleanly with a descriptive error message and reports an `error` message carrying the `init` request `id`.

### WASM Engine Initialization & Optional VAD
- GIVEN an official TinyASR WASM binary exporting `tinyasr_alloc`, `tinyasr_dealloc`, `tinyasr_load`, `tinyasr_clock`, `tinyasr_session_*`, and `tinyasr_file_*` and requiring `{ env: { now } }` imports
  WHEN `init`, `start`, `push`, `stop`, and `transcribe` messages are processed
  THEN the worker instantiates the module with `{ env: { now } }`, loads model and VAD bytes via `tinyasr_load`, streams PCM chunks via `tinyasr_session_*` emitting partial and final transcripts from JSON word events, and transcribes full buffers via `tinyasr_file_*`.

- GIVEN valid `wasm` and `model` buffers (and optional `language` and `vad` buffers)
  WHEN an `init` request message is received
  THEN the WASM module is instantiated, required exports are validated, the model and optional Silero VAD are initialized in WASM linear memory, temporary heap allocations are freed, and a `{ type: 'ready', id }` message is posted.

- GIVEN a WASM module missing required TinyASR exports or returning an error status during model or VAD initialization
  WHEN an `init` request message is received
  THEN any allocated WASM resources are released, the worker remains uninitialized, and an `{ type: 'error', id, message }` message is posted.

- GIVEN an already initialized worker
  WHEN a subsequent `init` request message is received
  THEN the previous engine instance is disposed cleanly before initializing the new instance.

### Streaming PCM Audio & Transcription
- GIVEN an active streaming session using the official TinyASR WASM ABI
  WHEN `tinyasr_session_push` or `tinyasr_session_finish` returns JSON `partial`, `commit`, or `replace` events
  THEN the worker posts typed `{ type: 'event', event }` outbound messages carrying `kind` (`partial`, `commit`, or `replace`), `source` (`vad` for `commit`, `model` for `partial` and `replace`), formatted `text`, and word-timed `segments` for committed and replaced utterances.

- GIVEN an initialized worker
  WHEN a `start` request message is received
  THEN the streaming session is reset and started and an `{ type: 'ack', id }` message is posted.

- GIVEN an initialized worker using the official TinyASR WASM ABI and a `start` message containing a `context` payload (`title`, `description`, `caption`, `score`)
  WHEN the streaming session is created via `tinyasr_session_new`
  THEN the worker invokes `tinyasr_session_set_context` with NUL-terminated UTF-8 strings (or `0` for omitted/empty slots) and `score` (`0` when omitted so TinyASR uses its default `1.5`), frees all temporary string allocations, and posts `{ type: 'ack', id }`.

- GIVEN an active streaming session using the official TinyASR WASM ABI
  WHEN a `setContext` message is received with a `ScribeContext` payload or `null`
  THEN the worker invokes `tinyasr_session_set_context` on the active session (passing `0` pointers and `0` score when `null` to clear biasing), frees all temporary string allocations, and posts `{ type: 'ack', id }`.

- GIVEN an active streaming session
  WHEN `push` messages containing 16 kHz mono `Float32Array` PCM chunks are received
  THEN non-empty chunks are forwarded to the engine and `{ type: 'partial', text }` messages are posted whenever a new non-empty partial transcript differs from the previously emitted partial.

- GIVEN an active streaming session
  WHEN a `stop` request message is received
  THEN the engine flushes remaining audio into a final `TranscriptionResult`, streaming state ends, and a `{ type: 'final', id, result }` message is posted.

- GIVEN an uninitialized worker or a worker without an active streaming session
  WHEN `push` or `stop` is received
  THEN an `{ type: 'error', id, message }` message is posted (omitting `id` for `push`) without crashing the worker.

### Full-Buffer Transcription
- GIVEN an initialized worker and a 16 kHz mono `Float32Array` audio buffer
  WHEN a `transcribe` request message is received
  THEN the engine transcribes the full buffer, frees temporary WASM heap allocations, and posts `{ type: 'final', id, result }`.

- GIVEN an initialized worker using the official TinyASR WASM ABI and a `transcribe` message containing a `context` payload
  WHEN the file transcription handle is created via `tinyasr_file_new`
  THEN the worker invokes `tinyasr_file_set_context` before pushing PCM chunks, frees all temporary string allocations, and posts `{ type: 'final', id, result }`.

- GIVEN an engine failure during `transcribe`
  WHEN a `transcribe` request message is processed
  THEN temporary WASM heap allocations are freed and `{ type: 'error', id, message }` is posted.

### Deterministic Disposal & Environment Safety
- GIVEN an initialized or active worker
  WHEN a `dispose` message is received
  THEN the engine instance and its WASM resources are disposed idempotently, internal references are cleared, and subsequent `init`, `start`, `stop`, or `transcribe` requests receive `{ type: 'error', id, message }`.

- GIVEN the `@twoBoots/scribe/worker` module imported in a non-worker environment (such as Node.js or SSR)
  WHEN the module is evaluated
  THEN no global worker registration error is thrown and `createTinyAsrWorkerHandler` remains callable with an injected `postMessage` sink.

- GIVEN the `@twoBoots/scribe/worker` module loaded in a dedicated browser Web Worker global scope
  WHEN the worker script executes
  THEN the worker automatically attaches its message handler to `self.onmessage` and posts outbound messages via `self.postMessage`.
