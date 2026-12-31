# Design: Fix Live Mode Model Loading & TinyASR WASM ABI (`fix-live-demo-tinyasr-abi`)

## Architecture Changes

1. **Real `dkaraush/tinyasr` WASM ABI Support (`src/worker/wasm-engine.ts`)**:
   - Provide default `{ env: { now: () => performance.now() / 1000 } }` WebAssembly imports (merged with `options.imports`).
   - Auto-detect the official TinyASR WASM ABI when `tinyasr_load` and `tinyasr_alloc` are exported:
     - Model & VAD load: `tinyasr_load(modelPtr, modelLen, vadPtr, vadLen, errPtr, 256)`
     - Streaming: `tinyasr_session_new` -> `tinyasr_session_push` (JSON events: `commit`, `replace`, `partial`) -> `tinyasr_session_finish` -> `tinyasr_session_free`
     - File/buffer transcription: `tinyasr_file_new` -> chunked `tinyasr_file_push` + `tinyasr_file_next` -> `tinyasr_file_finish` -> `tinyasr_file_free`
     - Word joining: respects `word.join` spacing and maps `word.start`/`word.end` seconds to `startMs`/`endMs` on `TranscriptSegment`.
   - Retain compatibility with the existing simple ABI (`tinyasr_init`/`tinyasr_feed`/`tinyasr_finalize`) for custom/test WASM modules.

2. **Verified CORS-Enabled Default URLs & Bundled Worker**:
   - Official verified URLs:
     - `wasmUrl`: `https://dkaraush.github.io/tinyasr/web/tinyasr.wasm`
     - `modelUrl`: `https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-es-it-pt.tzf.gz`
     - `vadUrl`: `https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz`
   - **Docs demo (`docs/components/ScribeDemo.vue` & `demo-controller.ts`)**: Add `vadUrl` field, set verified defaults, and bundle the built-in TinyASR worker via Vite `?worker&url` (`src/worker/index.ts?worker&url`) as the default `workerUrl` when none is entered.
   - **Browser playground (`demo/`)**: Add `DEFAULT_VAD_URL`, `DEFAULT_WORKER_URL = "./worker.js"`, emit `demo/dist/worker.js` in `demo/tsdown.config.ts`, wire `vadUrl` into `DemoConfig`, `demo/index.html`, `demo/src/view.ts`, and `demo/src/controller.ts`.

## Reuse Check
- Reuses `createScribe`, `createWorkerTinyAsrRuntime`, and `src/worker/index.ts` directly across both demos with zero new runtime dependencies.
