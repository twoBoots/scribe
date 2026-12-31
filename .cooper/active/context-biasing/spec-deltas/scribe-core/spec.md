# Spec Delta: Scribe Core (`scribe-core`)

## Requirements

### Live Microphone Streaming
+ - GIVEN a controller configured with `options.context` or invoked with `start({ context })`
+   WHEN `start()` initializes the runtime stream
+   THEN the effective `ScribeContext` (per-call override if provided, otherwise the controller's active context) is forwarded to `runtime.startStream(context)`.
+
+ - GIVEN an active listening session
+   WHEN `setContext(context)` is called with a `ScribeContext` or `null`
+   THEN the controller updates its active context and immediately forwards it to `runtime.setContext(context)` so biasing updates or clears without restarting microphone capture.
+
+ - GIVEN an idle or ready controller (not currently listening)
+   WHEN `setContext(context)` is called with a `ScribeContext` or `null`
+   THEN the controller stores the updated active context for subsequent `start()` and `transcribe()` calls and resolves cleanly.

### Audio File & Buffer Transcription
+ - GIVEN a controller configured with `options.context` or invoked with `transcribe(audio, { context })`
+   WHEN `transcribe()` invokes the runtime
+   THEN the effective `ScribeContext` (per-call override if provided, otherwise the controller's active context) is forwarded to `runtime.transcribeBuffer(pcm16k, context)`.

### Environment Safety, State & Cleanup
+ - GIVEN a destroyed controller
+   WHEN `setContext(context)` is called
+   THEN the call rejects with a `ScribeError` carrying code `INVALID_STATE`.
