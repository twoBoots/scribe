# Proposal: Fix Live Mode Model Loading & TinyASR WASM ABI (`fix-live-demo-tinyasr-abi`)

## Summary
Fix Live Mode model loading across both interactive demos (`docs/components/ScribeDemo.vue` and `demo/`) and align `src/worker/wasm-engine.ts` with the real `dkaraush/tinyasr` WebAssembly C ABI.

## Root Causes Addressed
1. Both demos defaulted to non-existent placeholder URLs (`/assets/tinyasr.wasm`, `cdn.telegram.org/tinyasr/...`) and omitted `vadUrl` (`silero_vad.onnx.gz`).
2. Both demos defaulted `workerUrl` to `""`, causing `createWorkerTinyAsrRuntime()` to reject with `UNSUPPORTED_ENVIRONMENT` unless a custom worker URL was manually supplied.
3. `src/worker/wasm-engine.ts` only recognized a synthetic WASM export set (`tinyasr_init`/`tinyasr_feed`/`tinyasr_finalize`) and did not pass `{ env: { now } }` imports or call the real `dkaraush/tinyasr` WASM exports (`tinyasr_alloc`, `tinyasr_dealloc`, `tinyasr_load`, `tinyasr_clock`, `tinyasr_session_*`, `tinyasr_file_*`).
