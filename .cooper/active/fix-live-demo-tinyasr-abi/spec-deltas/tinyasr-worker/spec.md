# Spec Delta: TinyASR Worker (`tinyasr-worker`)

### WASM Engine Initialization & Optional VAD
+ - GIVEN an official TinyASR WASM binary exporting `tinyasr_alloc`, `tinyasr_dealloc`, `tinyasr_load`, `tinyasr_clock`, `tinyasr_session_*`, and `tinyasr_file_*` and requiring `{ env: { now } }` imports
+   WHEN `init`, `start`, `push`, `stop`, and `transcribe` messages are processed
+   THEN the worker instantiates the module with `{ env: { now } }`, loads model and VAD bytes via `tinyasr_load`, streams PCM chunks via `tinyasr_session_*` emitting partial and final transcripts from JSON word events, and transcribes full buffers via `tinyasr_file_*`.
