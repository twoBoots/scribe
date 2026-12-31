# Spec Delta: TinyASR Worker (`tinyasr-worker`)

### Streaming PCM Audio & Transcription
+ - GIVEN an active streaming session using the official TinyASR WASM ABI
+   WHEN `tinyasr_session_push` or `tinyasr_session_finish` returns JSON `partial`, `commit`, or `replace` events
+   THEN the worker posts typed `{ type: 'event', event }` outbound messages carrying `kind` (`partial`, `commit`, or `replace`), `source` (`vad` for `commit`, `model` for `partial` and `replace`), formatted `text`, and word-timed `segments` for committed and replaced utterances.
