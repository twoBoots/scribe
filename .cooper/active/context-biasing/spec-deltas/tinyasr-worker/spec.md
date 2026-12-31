# Spec Delta: TinyASR Worker (`tinyasr-worker`)

## Requirements

### Streaming PCM Audio & Transcription
+ - GIVEN an initialized worker using the official TinyASR WASM ABI and a `start` message containing a `context` payload (`title`, `description`, `caption`, `score`)
+   WHEN the streaming session is created via `tinyasr_session_new`
+   THEN the worker invokes `tinyasr_session_set_context` with NUL-terminated UTF-8 strings (or `0` for omitted/empty slots) and `score` (`0` when omitted so TinyASR uses its default `1.5`), frees all temporary string allocations, and posts `{ type: 'ack', id }`.
+
+ - GIVEN an active streaming session using the official TinyASR WASM ABI
+   WHEN a `setContext` message is received with a `ScribeContext` payload or `null`
+   THEN the worker invokes `tinyasr_session_set_context` on the active session (passing `0` pointers and `0` score when `null` to clear biasing), frees all temporary string allocations, and posts `{ type: 'ack', id }`.

### Full-Buffer Transcription
+ - GIVEN an initialized worker using the official TinyASR WASM ABI and a `transcribe` message containing a `context` payload
+   WHEN the file transcription handle is created via `tinyasr_file_new`
+   THEN the worker invokes `tinyasr_file_set_context` before pushing PCM chunks, frees all temporary string allocations, and posts `{ type: 'final', id, result }`.
